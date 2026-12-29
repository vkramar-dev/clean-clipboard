import { codeLabel, deepReplacements, type MatchHandler } from './cleaner.ts';

const names = new Map<number, [string, string]>([
  [0x00a0, ['NBSP', 'No-Break Space']],
  [0x00ad, ['SHY', 'Soft Hyphen']],
  [0x1680, ['OGSP', 'Ogham Space Mark']],
  [0x2000, ['NQSP', 'En Quad']],
  [0x2001, ['MQSP', 'Em Quad']],
  [0x2002, ['ENSP', 'En Space']],
  [0x2003, ['EMSP', 'Em Space']],
  [0x2004, ['3/MSP', 'Three-Per-Em Space']],
  [0x2005, ['4/MSP', 'Four-Per-Em Space']],
  [0x2006, ['6/MSP', 'Six-Per-Em Space']],
  [0x2007, ['FSP', 'Figure Space']],
  [0x2008, ['PSP', 'Punctuation Space']],
  [0x2009, ['THSP', 'Thin Space']],
  [0x200a, ['HSP', 'Hair Space']],
  [0x200b, ['ZWSP', 'Zero Width Space']],
  [0x2013, ['–', 'En Dash']],
  [0x2014, ['—', 'Em Dash']],
  [0x2018, ['‘', 'Left Single Quotation Mark']],
  [0x2019, ['’', 'Right Single Quotation Mark']],
  [0x201c, ['“', 'Left Double Quotation Mark']],
  [0x201d, ['”', 'Right Double Quotation Mark']],
  [0x2026, ['…', 'Horizontal Ellipsis']],
  [0x202f, ['NNBSP', 'Narrow No-Break Space']],
  [0x205f, ['MMSP', 'Medium Mathematical Space']],
  [0x2060, ['WJ', 'Word Joiner']],
  [0x3000, ['IDSP', 'Ideographic Space']],
  [0xfeff, ['BOM', 'Zero Width No-Break Space']],
]);

const controls = [
  'NUL Null',
  'SOH Start of Heading',
  'STX Start of Text',
  'ETX End of Text',
  'EOT End of Transmission',
  'ENQ Enquiry',
  'ACK Acknowledge',
  'BEL Bell',
  'BS Backspace',
  'HT Horizontal Tabulation',
  'LF Line Feed',
  'VT Vertical Tabulation',
  'FF Form Feed',
  'CR Carriage Return',
  'SO Shift Out',
  'SI Shift In',
  'DLE Data Link Escape',
  'DC1 Device Control One',
  'DC2 Device Control Two',
  'DC3 Device Control Three',
  'DC4 Device Control Four',
  'NAK Negative Acknowledge',
  'SYN Synchronous Idle',
  'ETB End of Transmission Block',
  'CAN Cancel',
  'EM End of Medium',
  'SUB Substitute',
  'ESC Escape',
  'FS File Separator',
  'GS Group Separator',
  'RS Record Separator',
  'US Unit Separator',
];
controls[0x7f] = 'DEL Delete';
controls.push(
  'PAD Padding Character',
  'HOP High Octet Preset',
  'BPH Break Permitted Here',
  'NBH No Break Here',
  'IND Index',
  'NEL Next Line',
  'SSA Start of Selected Area',
  'ESA End of Selected Area',
  'HTS Horizontal Tabulation Set',
  'HTJ Horizontal Tabulation with Justification',
  'VTS Vertical Tabulation Set',
  'PLD Partial Line Down',
  'PLU Partial Line Up',
  'RI Reverse Index',
  'SS2 Single Shift Two',
  'SS3 Single Shift Three',
  'DCS Device Control String',
  'PU1 Private Use One',
  'PU2 Private Use Two',
  'STS Set Transmit State',
  'CCH Cancel Character',
  'MW Message Waiting',
  'SPA Start of Guarded Area',
  'EPA End of Guarded Area',
  'SOS Start of String',
  'SGCI Single Graphic Character Introducer',
  'SCI Single Character Introducer',
  'CSI Control Sequence Introducer',
  'ST String Terminator',
  'OSC Operating System Command',
  'PM Privacy Message',
  'APC Application Program Command',
);

const actions = {
  spaces: 'Unusual space · Replace with a regular space',
  hidden: 'Hidden break · Remove',
  controls: 'Control character · Remove',
};

export function deepAction(char: string) {
  const replacement = deepReplacements.get(char);
  return 'Deep Clean · Replace with ' + (replacement === '\n' ? 'LF' : replacement);
}

export function describe(char: string) {
  if (char === '\r\n') return ['CRLF', 'U+000D U+000A · Carriage Return + Line Feed'];
  const id = char.codePointAt(0)!;
  const code = codeLabel([id, 1]);
  const control = controls[id];
  if (control) {
    const split = control.indexOf(' ');
    return [control.slice(0, split), code + ' · ' + control.slice(split + 1)];
  }
  const [label, name] = names.get(id) ?? [code, 'Formatting character'];
  return [label, code + ' · ' + name];
}

// The preview only receives matches from inspect(). Never parse pasted text as HTML.
export function createPreview(text: string, panel: HTMLElement) {
  const fragment = document.createDocumentFragment();
  let start = 0;
  let count = 0;
  // Bound DOM work for pathological input. Inspection and copying always use the full text.
  const limit = 500;
  const match: MatchHandler = (char, offset, rule) => {
    if (++count > limit) return;
    const [label, description] = describe(char);
    const mark = document.createElement('mark');
    mark.dataset.rule = rule;
    mark.textContent = label;
    const action = rule === 'deep' ? deepAction(char) : actions[rule];
    mark.title = description + '\n' + action;
    mark.setAttribute('aria-label', description + '. ' + action);
    if (start < offset) fragment.append(text.slice(start, offset));
    fragment.append(mark);
    if (char === '\r\n') fragment.append('\n');
    start = offset + char.length;
  };
  function finish() {
    if (count > limit) {
      const note = document.createElement('small');
      note.textContent = 'Preview limited to 500 markers. Copy uses the full text.';
      fragment.append(note);
    } else {
      fragment.append(text.slice(start));
    }
    panel.replaceChildren(fragment);
  }
  return { match, finish };
}
