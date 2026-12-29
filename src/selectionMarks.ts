import { inspect, type Settings } from './cleaner.ts';
import { deepAction, describe } from './preview.ts';

const colors = { hidden: '#c34b00', spaces: '#005ad4', controls: '#d00044', deep: '#7132cf' };
const limit = 200;

interface Anchor {
  range: Range;
  char: string;
  rule: keyof typeof colors;
}

// Keep live DOM positions only while the selection exists. Selection.toString()
// may insert line breaks or collapse spaces, so offsets must be local to each node.
function anchorsFor(selection: Selection, rules: Settings) {
  const anchors: Anchor[] = [];
  for (let i = 0; i < selection.rangeCount && anchors.length < limit; i++) {
    const range = selection.getRangeAt(i);
    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
        return node.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      },
    });
    let node: Node | null = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
    while (node && anchors.length < limit) {
      const current = node as Text;
      node = walker.nextNode();
      const parent = current.parentElement;
      if (
        !parent ||
        parent.isContentEditable ||
        parent.closest('textarea,input,[role=textbox],script,style,noscript')
      )
        continue;
      const start = range.startContainer === current ? range.startOffset : 0;
      const end = range.endContainer === current ? range.endOffset : current.length;
      if (end <= start) continue;
      const part = current.data.slice(start, end);
      inspect(part, rules, false, (char, offset, rule) => {
        if (anchors.length >= limit) return;
        const pos = new Range();
        pos.setStart(current, start + offset);
        pos.setEnd(current, start + offset + char.length);
        if (!pos.getClientRects().length) return;
        const style = getComputedStyle(parent);
        if (style.visibility !== 'visible' || style.userSelect === 'none') return;
        anchors.push({ range: pos, char, rule });
      });
    }
  }
  return anchors;
}

type Pin = {
  x: number;
  top: number;
  bottom: number;
  underline: number;
  labels: string[];
  color: string;
};

let removeLayer: (() => void) | undefined;

export function clearMarks() {
  removeLayer?.();
  removeLayer = undefined;
}

export function showSelectionMarks(rules: Settings) {
  clearMarks();
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !document.body) return;
  const anchors = anchorsFor(selection, rules);
  if (!anchors.length) return;

  // A separate non-interactive layer keeps markers out of selection, clipboard
  // content and the page's text nodes. No selected strings go into the layer.
  const host = document.createElement('div');
  host.setAttribute('data-clean-clipboard-marks', '');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'all:initial!important;position:fixed!important;inset:0!important;display:block!important;' +
    'pointer-events:none!important;user-select:none!important;z-index:2147483647!important;' +
    'overflow:hidden!important;contain:strict!important;direction:ltr!important;';
  const shadow = host.attachShadow({ mode: 'closed' });
  const tip = document.createElement('div');
  tip.style.cssText =
    'position:absolute;display:none;background:#103c32;color:white;font:500 12px/1.5 system-ui,sans-serif;' +
    'border-radius:7px;padding:5px 9px;white-space:pre-line;max-width:min(330px,90vw);' +
    'box-shadow:0 2px 8px #0003;pointer-events:none;direction:ltr;';
  let pins: Pin[] = [];
  let active: Pin | undefined;
  let frame = 0;

  function draw() {
    frame = 0;
    hideTip();
    const groups = new Map<string, Pin>();
    for (const { range, char, rule } of anchors) {
      if (!range.startContainer.isConnected || range.toString() !== char) continue;
      const rect = range.getBoundingClientRect();
      if (
        !rect.height ||
        rect.bottom < 0 ||
        rect.top >= innerHeight ||
        rect.right < 0 ||
        rect.left >= innerWidth
      )
        continue;
      const x = Math.round(rect.left + rect.width / 2);
      const top = Math.round(rect.top);
      const bottom = Math.round(rect.bottom);
      // Ignore glyphs scrolled behind a clipped container or sticky toolbar.
      const target = document.elementFromPoint(x, (top + bottom) / 2);
      const parent = range.startContainer.parentElement;
      if (target && parent && !parent.contains(target) && !target.contains(parent)) continue;
      const key = x + '/' + top;
      const [short, description] = describe(char);
      const label = short + ' · ' + description + (rule === 'deep' ? '\n' + deepAction(char) : '');
      const underline = rule === 'deep' && char !== '\r\n' ? Math.max(4, rect.width) : 0;
      const same = groups.get(key);
      if (same) same.labels.push(label);
      else groups.set(key, { x, top, bottom, underline, labels: [label], color: colors[rule] });
    }
    pins = Array.from(groups.values());
    const fragment = document.createDocumentFragment();
    for (const { x, top, bottom, underline, color } of pins) {
      const line = document.createElement('div');
      // Underline visible punctuation so a vertical pin never crosses the glyph.
      const width = underline || 2;
      const height = underline ? 2 : bottom - top;
      line.style.cssText =
        'position:absolute;pointer-events:none;border-radius:2px;' +
        `left:${x - width / 2}px;top:${bottom - height}px;width:${width}px;height:${height}px;background:${color};`;
      if (!underline) {
        const dot = document.createElement('div');
        dot.style.cssText =
          'position:absolute;top:-3px;left:-3px;width:6px;height:6px;' +
          'border:1px solid white;border-radius:50%;box-shadow:0 1px 2px #0004;background:inherit;';
        line.append(dot);
      }
      fragment.append(line);
    }
    shadow.replaceChildren(fragment, tip);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function hideTip() {
    active = undefined;
    tip.style.display = 'none';
  }
  function hover(event: PointerEvent) {
    if (event.buttons) return hideTip();
    let closest: Pin | undefined;
    let distance = Infinity;
    for (const pin of pins) {
      const dx = Math.abs(pin.x - event.clientX);
      if (
        dx < distance &&
        dx <= Math.max(6, pin.underline / 2) &&
        event.clientY >= pin.top - 4 &&
        event.clientY <= pin.bottom + 1
      ) {
        closest = pin;
        distance = dx;
      }
    }
    if (!closest) return hideTip();
    if (active === closest) return;
    active = closest;
    const labels = closest.labels;
    tip.textContent =
      labels.slice(0, 4).join('\n') + (labels.length > 4 ? '\n+' + (labels.length - 4) : '');
    tip.style.display = 'block';
    tip.style.left = '0';
    const { offsetWidth: width, offsetHeight: height } = tip;
    let left = closest.x - width / 2;
    let top = closest.top > height + 12 ? closest.top - height - 8 : closest.bottom + 6;
    const current = document.getSelection();
    if (current?.rangeCount === 1) {
      const area = current.getRangeAt(0).getBoundingClientRect();
      // Prefer the near edge of a short selection to obscuring its other lines.
      if (area.top > height + 10 && closest.top - area.top < 90) top = area.top - height - 8;
      else if (area.right + width + 16 < innerWidth && area.right - closest.x < 130) {
        left = area.right + 10;
        top = (closest.top + closest.bottom - height) / 2;
      }
    }
    tip.style.left = Math.max(4, Math.min(left, innerWidth - width - 6)) + 'px';
    tip.style.top = Math.max(4, Math.min(top, innerHeight - height - 6)) + 'px';
  }

  document.documentElement.append(host);
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  document.addEventListener('pointermove', hover, true);
  document.addEventListener('pointerleave', hideTip);
  window.addEventListener('pagehide', clearMarks);
  const resize = new ResizeObserver(schedule);
  resize.observe(document.body);
  removeLayer = () => {
    resize.disconnect();
    cancelAnimationFrame(frame);
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', schedule);
    document.removeEventListener('pointermove', hover, true);
    document.removeEventListener('pointerleave', hideTip);
    window.removeEventListener('pagehide', clearMarks);
    host.remove();
  };
  draw();
}
