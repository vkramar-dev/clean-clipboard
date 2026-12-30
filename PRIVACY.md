# Clean Clipboard privacy

Clean Clipboard processes text locally. It uses no analytics, accounts, remote servers or network requests. It does not poll the clipboard or keep a history of copied text.

The extension requests site access on HTTP and HTTPS pages to check selected text and clean it during a copy. The script runs in the main document and skips selections in text fields and editable elements. Only on chatgpt.com does it also check text passed to supported Copy buttons. Selection checks continue when automatic cleanup is off. The background script receives only totals by category. It clears the selection indicator when you deselect the text.

When Show Invisible On Selection is on, the extension places a temporary overlay on the page. It uses text ranges to position markers and shows character names and codes on hover. The page can detect the presence of the overlay. The extension removes it when you clear the selection. It does not store or transmit the selected text.

On chatgpt.com, a page-context script shares rule settings, numerical counts and up to four matched Unicode code points with the isolated content script through DOM events visible to page scripts. These events contain no copied text. The tab holds the current selection summary and last copy summary in memory for the popup. Each contains counts, up to four distinct matched code points with their frequencies and an overflow flag. The last copy also includes time, method and mode. Reloading or closing the page clears the summary.

The inspector uses the text from your paste event to preserve the original line endings while the field is unchanged. Clearing the field or closing the popup discards the text. Collapsing the inspector keeps the input available in the open popup. Clicking its copy button writes the result to the operating system clipboard. Applications and clipboard history features on your device may retain that text independently.

The extension stores the display preference, mode and cleanup rules in local extension storage. Removing the extension removes its settings. You can pause automatic cleanup from the popup and restrict site access through your browser's extension controls.

## Chrome Web Store Limited Use

Clean Clipboard complies with the Chrome Web Store User Data
Policy, including its Limited Use requirements.

All user data is processed locally and exclusively for the
extension's stated functionality. No user data is sold or
used for advertising, profiling or creditworthiness assessment.
