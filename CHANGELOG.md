# Changelog

## 0.28.0 — 2026-12-19

- **A formatting change is one change.** Bold is a pair of delimiters, and the diff saw two of
  them in two places, so suggesting that a phrase be set in bold produced two suggestions:
  `{++**++}` before it and `{++**++}` after. A reviewer could accept one and reject the other
  — an ordinary click each — and be left holding `The **treaty of 179`, half a pair, in a
  document whose markup no longer parses. Links split the same way, into `{++[++}` and
  `{++](https://…)++}`. The pair and the words it wraps are one proposal, so they are now
  written as one mark, `{~~treaty~>**treaty**~~}`, which rejects to `treaty` and accepts to
  `**treaty**`, balanced by construction with nothing left to settle by halves. Bold, italic,
  underscores, code and links.
- Worth being exact about the cause, because the usual explanation — *CriticMarkup cannot
  nest* — was not it. Nothing needed to nest: that substitution is ordinary CriticMarkup and
  the asterisks in it are just characters. The fault was in how the diff grouped them, and
  the page already did the right thing for one case, a backticked span, because the tokenizer
  keeps one whole. This is the same grouping for the rest. No syntax was invented: a file
  written here is still a file any other CriticMarkup tool reads.
- Changing a word inside something already formatted still marks the word and leaves the
  formatting alone — `The **{~~old~>new~~} treaty**` — and where the phrase carries a
  highlight the formatting goes in as two marks after all, deliberately: one mark cannot hold
  another, and losing somebody's comment to tidy the markup is the worse trade.
- The node fuzzer now wraps and unwraps formatting as it goes, and generates documents that
  already carry some, so the pairing is checked against the invariants — reject-all is the
  original, byte for byte — rather than only against the cases somebody thought of. 900
  sessions of up to 14 edits.

## 0.27.2 — 2026-12-08

- **A file greyed out in the open dialog.** Picking a file the assistant had just written, the
  dialog sometimes drew it disabled — a `.md` among other `.md` files, the only one of them
  written in the last minute. macOS decides whether a file can be picked by resolving its
  type and asking whether it conforms to what the page allows; for a file replaced seconds
  ago the type has not settled, so nothing conforms and it is drawn as though it could not be
  opened. That moment is the system's and no filter makes it shorter. What was ours is the
  filter: it asked for `text/markdown`, which macOS does not define — it exists only where
  some installed editor declared it — and a narrow filter built on an exotic type is the one
  most easily missed. Every `.md` is plain text, and `public.plain-text` is a type macOS has
  always known, so that is what is asked for now, with the extensions spelled out. Save as
  uses the same filter and gets the same benefit.
- Worth knowing either way: a greyed file can still be opened by double-clicking it, the
  dialog's format menu still offers *All Files*, and in folder mode the dialog is not in the
  way at all — the list on the left opens files directly, and since 0.20.0 a file something
  else rewrites is noticed and reloaded without being asked for.

## 0.27.1 — 2026-12-08

- **A line break that was never meant.** A hard-wrapped file breaks its lines where somebody's
  editor ran out of room. In the document those breaks are kept, because what you see should
  match what you edit. In a comment they were not meant at all — a comment is one piece of
  prose however it was wrapped — and the browser collapsed each one to a space, which between
  two Chinese characters is a space nobody typed: «另有一处「马罗什河 谷」». Fixed where a
  comment is shown and where it is printed.
- Printed paragraphs are reflowed to the page for the same reason. A printed document wrapped
  at the width of somebody's editor is the wrapping of a file, not of a page. The join is
  decided by the characters that will actually sit next to each other once the markup is
  drawn, not by the source: the line after a suggestion begins with a brace, and a brace is
  not what the reader sees.
- The rule in the margin beside a changed paragraph now has room inside the text column. It
  was drawn in the page margin, where a printer clips it: it was in the HTML, correct, and
  on no sheet of paper.

## 0.27.0 — 2026-12-08

- **Figures.** `![alt](path)` went unhandled: the `!` was left as text and the rest was eaten
  by the link rule, so a figure read as a stray exclamation mark and a dead link — and a
  relative path was refused outright, while a `./` one resolved against the page rather than
  the document and missed anyway. An image now shows as a compact figure, caption and file
  name, and the picture itself when it is clicked. Not by default: a thousand-pixel
  screenshot in the middle of a list of cells makes the list unscannable, and a reviewing
  surface is for scanning. The caption keeps its place in the source, so it can be selected,
  commented on and rewritten like the prose it is. A relative path is read through the folder
  handle against the document's own directory; a remote image is fetched when it is opened
  and never before, because this page otherwise makes no network request and loading one on
  sight would tell its host you are reading the document.
- **Printing**, and with it PDFs: in a browser they are the same button, so there is no
  separate export and no PDF library here. **Print** in the toolbar prints the view you are
  reading. What it prints is built for paper rather than the screen with its panes hidden:
  one column, no buttons, no rows. Marks read in grey, because red and green are the same
  grey on a laser printer — underline for inserted, strikethrough for deleted, both for a
  substitution, a rule in the margin beside a paragraph that was touched. Comments are
  numbered notes at the end with whose they are; a signature with nothing written on it
  prints as the name, small, since on paper who proposed something is part of reading it.
- Figures print at the smaller of the column width and their own size at 96dpi, never blown
  up — Markdown has no size syntax, so the rule comes from here, and a 300-pixel image across
  the measure is 46dpi and looks it. A figure that could not be read prints as a box with its
  path in it, because a printed document silently missing a figure is a lie.
- `⌘P` prints the same document, with whatever figures are already loaded; the button loads
  them first. **Print** is a button and not only a shortcut because in a panel the shortcut
  goes to the app around the page.
- The README has a table of contents, and the To do list is empty for the first time.

## 0.26.0 — 2026-12-08

- **A change and the reason for it, in one gesture.** Select a phrase, choose **Edit**,
  rewrite it, and fill in the optional **Why**. It used to cost two gestures and the thought
  in between: commit the rewrite, find the mark's row, write the comment there — by which time
  the reason, which is worth more than the change, had often gone unwritten. The arrangement
  it writes is the one 0.22.0 made editable, a comment directly after the mark.
- Both go in on a single write, so one `⌘Z` takes back both: changing something and saying why
  is one act. A reason by the same hand that made the change is the signature and the reason
  at once, so it is written as one comment rather than a name and then a note —
  `{~~treaty~>agreement~~}{>>@you：Treaty overstates it.<<}`, not `{>>@you<<}{>>@you：…<<}`.
- Filling in only the reason and leaving the text alone writes the comment and marks nothing:
  opening a sentence, reading it again and deciding it can stand is an outcome worth
  recording. With tracking off there is no mark for a reason to hang on, so it stands on its
  own where the change was.
- Not in the block editor, and not going there: a block commit can produce three suggestions
  and nothing says which one the reason belongs to, and a reason filed against the wrong
  change is worse than one typed into a row afterwards. The selection has exactly one edit in
  it, which is what makes it answerable.

## 0.25.0 — 2026-12-08

- **Redo.** Undo is the only safety net here — a commit writes straight to the source
  string — so the stack already existed: whole copies of the source, eighty of them, kept per
  document. Redo is the other direction of the same stack, on the **Redo** button, on `⌘⇧Z`,
  and on `⌘Y` as well for the habit that expects it.
- Two rules decide whether it is trustworthy, and both are kept. A new edit ends the future,
  because the document went another way and what was undone is not coming back. And reading
  the file in afresh — a reload from disk, a revert to the saved text — ends both directions,
  because what an undo or a redo would put back was written against a document that is gone.
  Switching documents keeps each one's two stacks beside the other's, as it already did for
  undo.

## 0.24.0 — 2026-12-08

- **Says why the shortcuts are dead before the first click.** In a panel the page does not
  have the keyboard until something in it is clicked, so `⌘S` goes to the app around it and
  nothing happens here — which reads as the shortcut being broken rather than as the page not
  being listening yet. The focus rule is not ours to change and should not be: a frame that
  grabbed the keyboard on sight would be worse. What is ours is saying so. In a frame, and
  only in a frame, a line floats over the document saying the shortcuts are not the page's
  until it is clicked, and the first click anywhere takes it away — a keystroke the page did
  hear takes it away too, because then it was never true. It is fixed and deaf to the mouse,
  so nothing in the document moves for it and nothing under it stops working.
- With that, the To do list is down to printing.

## 0.23.0 — 2026-12-08

- **Using it, in three sections.** Still one README — the file does not want splitting, the
  chapter on using it did. Three readers wanted different halves of it and waded through each
  other's: somebody who wants to open a document and mark it up, somebody who wants the panel
  and the version machinery, and an assistant, which wants the prompts and the commands
  exactly and nothing in between. So: **Using it**, **Going further**, **For an assistant**,
  in that order, each saying in a line who it is for. The design reasoning stays where it
  was — it is half of why the thing is the way it is, and it belongs to the chapters that
  explain each piece rather than to a section of its own.

## 0.22.0 — 2026-12-08

- **A comment on a change.** Selecting words inside a suggestion and asking for a comment was
  refused, because a comment there would have to nest inside the mark — but the file format
  already allows the other arrangement: `{>>…<<}` written directly after a mark belongs to that
  mark, which is how signatures are written and how the reason under a change is already shown
  and edited. So nothing was in the way except the offer. Both places have it now. A selection
  inside a suggestion is offered **Comment**, and the popover says what it will attach to —
  the whole suggestion, not the words, since those cannot hold a mark of their own. And a row
  for a suggestion with nothing said on it offers `Comment ✎`; before, the row only let you
  edit a comment that already existed, so a change could be commented on only if it already
  had a comment.
- Where the suggestion carries nobody's name the comment becomes the reason under it and signs
  it, which is the only reading the format has for a comment in that position. Where it is
  already signed, the comment goes in after the signature and stands as a comment of its own:
  writing your words into somebody else's bare signature would have published them under
  their name, which is what the first version of this did.

## 0.21.0 — 2026-12-07

- **The one button on a comment is named for what it does.** A change offers ✓ and ✕, accept
  and reject. A comment has nothing to accept: CriticMarkup has no resolved state, so
  resolving one is removing it from the file — and a lone ✓ beside a comment read as "agree"
  rather than "take this away", so people went looking for a delete button and did not find
  the one they were looking at. Word can show both because it keeps resolved comments in the
  document, greyed out; here they are one act, and adding a ✕ that did what ✓ already did
  would have been worse. So: ✕, labelled *Remove this comment*, saying in its tooltip why
  there is only one of it. A highlight with nothing written on it is *Remove this highlight*;
  one with a note is a comment, which is what the person made.

## 0.20.0 — 2026-12-07

- **The page notices on its own that the file changed.** Refresh asked; this does not have to
  be asked. While a document with a file behind it is open, the file is stat-ed about once a
  second and read only when its timestamp moves — a stat is cheap and these are small files.
  With nothing of yours unsaved the file wins, because it is the document and you were reading
  a copy of it: it is reloaded in place, with the scroll position kept. With something of yours
  pending, a strip asks — reload, or keep yours and leave the file alone — since choosing
  between two versions is not a decision to make on somebody's behalf. Dismissing it says
  nothing more until the file moves again.
- This is as close to watching an assistant edit as a page with no server gets. What is left
  over is collision rather than refresh: two writers, last one wins. When both sides have
  moved, the merge machinery already here is the honest answer, and the save-time check still
  asks separately, so nothing is decided for you twice. Needs a file handle, so: Chrome, or
  the panel.

## 0.19.0 — 2026-12-07

- **Editing one word in a long reviewed paragraph wiped out every suggestion already in it.**
  A block is rebuilt by diffing the original against what you typed, and the result replaces
  the block — so the suggestions nobody touched were derived afresh, and afresh is not the
  same as kept. Two ways it went wrong. The word diff gave up above 360,000 matrix cells and
  emitted the stretch as one deletion and one insertion, which made a single giant
  suggestion out of the whole paragraph and reverted all ten already in it to the text they
  were proposed against; a 1,000-character Chinese paragraph is past that limit, and whether
  it blew depended on how near the top of the paragraph you were editing, which is why it
  looked intermittent. Below the limit the diff did run, and shredded each long substitution
  wherever its two sides happened to share a character — Chinese, diffed character by
  character, shares plenty — leaving a dozen fragments where there had been one suggestion
  and the note that hung off it adrift at the end of the paragraph.
- The rebuild now starts from what the editor showed you, which is what says where you
  actually touched the block. Everything outside that is copied out of the file byte for
  byte: marks, names, notes, highlights, all of it. Only the stretch you reached is rebuilt,
  and a cut lands on a mark boundary or between words, never inside either — so reject-all
  still reproduces the original exactly, because the copied parts are the original's own
  bytes and the rebuilt stretch is derived from the original between them.
- An edit that begins or ends hard against a mark is taken as a refinement of that mark
  rather than a change standing beside it: typing an X onto somebody's suggested TWO re-makes
  their suggestion as TWOX instead of leaving `{~~two~>TWO~~}{++X++}`, one word in two marks.
  Rewriting inside a suggestion re-makes the whole of it as one mark, re-signed by whoever
  rewrote it, with any note on it kept right where it was.
- A note the rebuild cannot place now goes to the end of the stretch that was rebuilt instead
  of the end of the paragraph. The rest of the paragraph never moved; neither should it.
- The diff no longer gives up on a stretch too big for one matrix. It cuts both sides at a
  token they each hold exactly once and diffs the halves.
- Two property fuzzers, `test/fuzz.test.mjs` and `test/uifuzz.test.mjs`, which generate
  documents and drive edits at them — the first through the rebuild, the second through the
  real page in a browser — checking after every step that the markup is well formed, that
  reject-all still reproduces the original and that no suggestion went missing. Both take a
  seed and shrink a failing session to the fewest steps that still fail. The first bug they
  found: refining somebody else's suggestion left their name floating at the end of the
  paragraph, attached to nothing.

## 0.18.1 — 2026-12-07

- **Editing a block destroyed every highlight in it.** A block is rebuilt from the original,
  diffed against what you typed, and the suggestions it already held are carried across by
  what they change — but a highlight is not a change. It wraps words that are staying, so
  nothing carried it: the words came through and the mark around them did not, and the
  comment hanging off it was left at the end of the block pointing at nothing. Comment on two
  phrases, fix a typo in a third, and both highlights were gone.
- They are measured against the original now and put back where they were, comments and all.
  A highlight only comes back if the edit left its words alone: marks cannot nest, so a
  highlight wrapping a suggestion would be invalid markup and would not reject back to the
  original. Where the edit went through the highlighted words, that highlight is dropped and
  its comment falls to the end of the block as before; the others are untouched.
- An insertion right at the edge of a highlight lands outside it. The first version of this
  put it inside — `{=={++now ++}a a a==}` — which looked right and quietly broke rejecting.
- A `highlights-survive` scenario covers the four cases, and checks after each that rejecting
  everything gives the untouched text back byte for byte.

## 0.18.0 — 2026-12-07

- **A link asks before it takes you anywhere.** A link in the document is two things at once,
  somewhere to go and text to edit, and clicking one only ever did the first — so a line that
  was nothing but a link could not be opened for editing at all. The going was worse than
  useless in a side panel, which has nowhere to put a new tab and lost the review instead.
  Clicking a link now asks: edit the block it sits in, open the link, or copy it. Holding
  ⌘ or Ctrl (or a middle click) goes straight there without the question, the way Word uses a
  modifier. Either way this page stays where it is.
- Where a panel will not allow a new tab at all, the link goes on the clipboard and the toast
  says so, rather than nothing happening.

## 0.17.0 — 2026-12-07

- **A comment box the size of a comment.** It was a one-line input in a popover sized for a
  phrase — the wrong shape for the one thing here that is usually a paragraph, the reasoning
  under a change: you wrote into a slot that scrolled sideways and could not see what you had
  said. It is now the same box the edit form uses, as wide as that one and growing to about
  eight lines as you write. Enter adds the comment, Shift+Enter is a line break, Esc cancels.
- The row where an existing comment is edited grows the same way, so a long one can be reread
  and reworked where it lives rather than in a single line of it.
- Line breaks in a comment are kept now; blank lines are still collapsed, since a blank line
  inside a mark makes it a block of its own and would cut the paragraph it belongs to in half.

## 0.16.1 — 2026-12-07

- **Copying two blocks brought the controls with it.** Drag a selection across a paragraph
  break and the `+` and `−` that sit in the gap came out in the paste, because the browser,
  which knows only what is laid out between the two, counted them as text. They are controls,
  not document, so they are no longer selectable — nor is the rail, nor the ✓/✕ of a mark row,
  nor the ✎ on a comment.
- **And it brought the page with it.** Every copy that starts in the document is now the
  page's own: the selection is resolved to markdown and put on the clipboard as plain text,
  with no `text/html` flavour at all. That flavour carried the page's fonts and colours into
  any editor that prefers it — out of dark mode, a document pasted as near-white type on a
  white page. Nothing that leaves here should carry its styling.
- A selection spanning two blocks is resolved properly now, rather than being left to the
  browser: a replacement in it used to arrive with its old and new words run together,
  "threenineteen". The guard that refused it was only ever about the popover, which anchors
  what it offers to a single block; copying has no such need.
- A `copying` scenario drags across a paragraph break and reads the clipboard back.

## 0.16.0 — 2026-11-26

- **Refresh.** The page read a file again when you switched back to it, but the document in
  front of you was never looked at twice, so an assistant rewriting it underneath went
  unnoticed until the next save asked an awkward question. **Refresh** reads it now, on
  demand, and keeps you where you were reading. With nothing of yours unsaved it simply takes
  what the file says; with work of your own in it, it asks — reload and lose yours, or keep
  yours and leave the file alone. The button appears only for a document with a file behind
  it, since there is nothing to re-read otherwise. Noticing without being asked is the next
  job on the list.
- **A horizontal rule can be edited.** `---` on its own was locked, like a code block, on the
  grounds that a rule has nothing in it to edit — but it is one short line of text, it tracks
  like any other, and a locked block refuses in silence, which reads as the page being broken
  rather than as a decision. Its row was also seven pixels tall; it now has something to aim
  at.
- Two bugs found underneath that one. Reloading the document already in front of you went
  through `activate`, which returned early for the index it was already on — and when told to
  go anyway, its first act was to copy what was in memory back over the text just read from
  the file. And `Refresh` asked the record whether anything was unsaved, which answers for the
  state before you typed; for the open document the live state is the authority.

## 0.15.0 — 2026-11-26

- **A frame is asked whether it can save, instead of being assumed unable to.** The page used
  to settle this by position — `window.self === window.top` — and send every reviewer in a
  panel off to copy text by hand. Measured, a same-origin `http(s)` frame opens the file
  dialog quite happily, with or without a sandbox that keeps `allow-same-origin`; only a
  sandbox without it, or a frame of a `file://` page, refuses with `SecurityError`. Two of the
  four can save, and where the page is sitting cannot tell them apart.
- So the pickers are offered wherever they exist, the first refusal is believed, **Save as**
  and **Open folder** withdraw when it arrives, and the labels are redrawn to say what was
  just learned. `AbortError` — a dialog closed, or one the browser had nowhere to show — is
  not a refusal and costs nothing.
- Where the picker is refused, Save still opens the whole document for copying, and that panel
  now carries a **Download** link for the reader to click. Downloads stay positional on
  purpose: a frame without `allow-downloads` throws a script-driven one away in silence, and a
  save that quietly does nothing is worse than one that hands you the text.
- The `torn-out` scenario now presses Save inside a frame and checks the whole sequence: both
  pickers offered beforehand, both withdrawn after the refusal, and the document offered for
  copying with a download beside it.

## 0.14.3 — 2026-11-25

- **The Save button is called Save everywhere.** It used to be named after the mechanism —
  *Download* in a browser with no file picker, *Copy* inside a frame, which cannot write
  files at all — and that read as the button being missing: twice someone looked for Save in
  a panel, found a greyed-out *Copy*, and concluded there was no way to keep their work. Save
  is what is wanted; which of the three ways it happens is circumstance. The tooltip says
  which, and what comes back after pressing it says it plainly.

## 0.14.2 — 2026-11-25

- **The documents drawer could be opened and not closed.** Below 880 pixels — a side panel,
  a phone — the panes stop having columns of their own and come out over the document. The
  documents drawer came out of the top left corner, which is where its own ◧ button is: the
  button was underneath it, the click never reached it, and there was no way back. The
  outline drawer only looked well-behaved because it comes out on the other side.
- A drawer now starts where the document starts, so the bar it was opened from and the
  status line stay put and stay usable, and the button that opened it closes it again. The
  rest of the page dims while one is open, and clicking it — or Esc — closes the drawer.
  A pane that still has a column of its own is left alone by both.
- The `widths` scenario now opens the documents pane and closes it again three ways at panel
  width, and checks that neither a click in the document nor Esc disturbs a pane with a
  column of its own.

## 0.14.1 — 2026-11-25

- **Inside a frame, the way out was greyed out.** There is no file picker and no download
  there, so Save as is not shown and Save is Copy — and Copy was disabled until something
  changed, which meant a document carried in the page could not be taken out of it at all.
  A document with no file behind it — carried, pasted, a blackline, a file read through the
  old file input — can now be written out whenever you like, dirty or not: there is nothing
  for it to match, and in a frame what is on the screen is the only copy.
- A tutorial marked up inside a frame can be copied out too, and the tooltips stop pointing
  at a *Save as* that is not on the screen.
- The unsaved-work strip now appears for real unsaved edits rather than for any document
  without a file, so a carried document no longer opens under a warning.

## 0.14.0 — 2026-11-25

- **A document can ride inside the page.** Append
  `<script type="text/markdown" data-name="x.md">…<\/script>` to the file and the page opens
  on that document instead of the tutorial; several of them open as several documents.
  `tools/carry.mjs` writes such a copy from one or more markdown files.
- This is the third way in, and it is for the case the other two do not reach: something that
  can write a file or publish a page but cannot touch the browser it will be read in — an
  assistant in a container of its own, a chat app rendering HTML in a canvas. A carried
  document arrives as a saved one, and saving from there is a copy, not a file; closing the
  loop still wants `tools/panel.mjs`, which has to run where the browser is.
- The scan waits for the rest of the page, so the document can be appended at the end, where
  it is natural to put it; a host that got in first with `open` keeps what it sent.
- A `carried` scenario builds a page with the tool and reads it back, closing script tag in a
  code fence and all.

## 0.13.0 — 2026-11-19

- **Unsaved work is kept, and said out loud.** A page at the top of a tab gets to ask before
  it closes. A page drawn inside another app — an assistant's side panel, a canvas, any
  iframe — does not: the host removes the frame and `pagehide` is the first and last the page
  hears of it. A review done in one of those was lost that way, so now two things happen.
- While there is unsaved work in a frame, a strip above the document says that the app around
  it can close or redraw it without asking, and offers the one button that gets the text out.
- And every unsaved document is kept in the browser as it is edited — written on a pause in
  typing, and again on `pagehide`, which is the last moment a frame is given — then offered
  back the next time the page opens: *Unsaved work from last time.* What comes back is what
  you had, still unsaved. A frame sandboxed without same-origin has no storage at all and
  nothing can be kept for it; there the strip says so rather than implying a safety net that
  is not there.
- A `torn-out` browser scenario does what the host did: it draws the page in a frame, marks a
  document up, removes the frame with no warning, draws it again, and takes the work back.

## 0.12.0 — 2026-11-19

- **Tracking can be turned off.** The status strip says *Tracking on*; click it and the page
  becomes an ordinary editor — what you type goes straight into the text, unsigned, with
  nothing for anyone to accept or reject. It is for the pass before the review: your own
  draft, your own typos. The strip changes colour while it is off, and it is on again every
  time the page is opened, because a change nobody can see is the more expensive mistake.
- Suggestions already in a block survive an untracked edit: rewrite a paragraph somebody else
  has marked up and their marks come back as they were, names and notes on them. Turning
  tracking off never quietly accepts another reviewer's work. Comments and highlights are
  unaffected either way — a comment is not a change.
- **Clicking anywhere else ends the edit.** It used to end only inside the notebook, so a
  click on the documents pane, the toolbar or the status line left an editor open behind it;
  and a block you had opened but not changed kept its editor on screen with nothing behind it.
  Both are fixed. A click on a control still reaches that control first and then commits, so
  nothing has to be clicked twice.
- A new `tracking-off` browser scenario covers both: the editor closes on a click into the
  documents pane and on a toolbar button, the untracked change lands on disk as plain text,
  and the other reviewer's suggestion is still there, signed, beside it.

## 0.11.0 — 2026-11-19

- **Edit on a selection edits just the selection.** It used to open the whole block, so fixing
  three words in a long paragraph meant finding them again in the editor. Now a small box opens
  over the selection holding only what you selected, with the cursor at its end: retype, press
  Enter, and the change is recorded as a signed, word-level suggestion where it stands —
  `{~~three~>two~~}{>>@you<<}`, not a rewritten paragraph. Shift+Enter is a line break, Esc
  leaves everything as it was, and emptying the box marks the selection for deletion. A
  selection inside an existing mark still opens the block, since a mark cannot be edited from
  inside another one.
- **Livelier colours.** Insertions are a clearer green and deletions a clearer red, in light and
  dark, still at least 4.45:1 against the page. The block being edited has an orange frame and
  rail, so where you are typing is obvious at a glance.
- The browser suite checks that the box holds only the selection, sits wholly on screen, takes
  Esc without changing anything, writes one small replacement to disk, and that rejecting it
  gives the paragraph back byte for byte.

## 0.10.0 — 2026-11-17

- **The Compare picker lists the open file's git history** when the folder you opened is the top
  of a repository: every commit that changed it, newest first, as `date · message · hash`.
  Choosing one compares against that version, and **Open as suggestions** works from there as it
  does for any file. The newest is called *last commit*, so comparing against it shows what has
  changed since you last committed. Until now this took `node tools/history.mjs` in a terminal,
  and the people this tool is for are the ones a terminal step loses.
- The page reads the repository itself, with no git installed, and only ever reads — no object
  written, no ref moved, nothing locked. It follows the first-parent line, the commits
  `git log --first-parent -- <file>` lists, and does not follow renames.
- A reader that understood only loose objects would work on a fresh repository and go quietly
  blind the first time git packed it, which git does by itself. So packs are read from the
  start: the version-2 index, every entry type, deltas named by distance and by hash, chains of
  them as deep as git builds. The browser's decompressor cannot say where a zlib stream ends, so
  each pack entry is cut out exactly, at the offset where the index says the next one begins.
- What it does not understand it refuses out loud rather than reads wrongly: a SHA-256
  repository, the index format git stopped writing in 2008, a folder that is a worktree or a
  submodule and keeps its history somewhere else. A folder inside a repository but below its
  top cannot reach the `.git` above it, and the picker says so instead of showing nothing.
- `test/git.test.mjs` reads every object in a repository twice — with the page's reader and with
  `git cat-file` — and compares them byte for byte, then compares the history of every file with
  `git log --first-parent`. On this repository: 385 objects, 274 loose and 111 packed, all
  identical; 21 files, every history matching. `--fixtures` builds four more repositories —
  loose, packed with each kind of delta, and mixed — with delta chains thirty-six deep, which a
  small project's own history never has. A `git-history` browser scenario reads a real
  repository through the page's handle API and checks what it chose against `git show`.
- `tools/history.mjs` stays, for a browser without folder access or a folder below the top of a
  repository. The To do list is empty but for the idea that was turned down.

## 0.9.1 — 2026-11-17

Two reviewers in turn — one marks a document up, the next opens it and keeps going — worked,
in that both sets of changes ended in one file and rejecting everything still gave the
original back. What it did not do was keep track of whose was whose, which is most of the
point.

- **A mark keeps the name it had when its block is rebuilt.** Editing a block derives every
  mark in it afresh from the original, so a suggestion the last reviewer left came back with
  nobody's name on it and their comment adrift at the end of the paragraph. A mark that was
  already there and has not changed now returns with its name and its note, keyed by what the
  mark does, since that is the only thing that survives a rebuild. One pass of review no
  longer erases the one before it.
- **Every mark is signed, not only the first of an edit.** One edit that changed two words in
  a paragraph produced two suggestions and stamped one of them. Tracked changes trade
  verbosity for a history, and a mark nobody can be asked about is not much of a history.
- A comment carried back onto the suggestion it belongs to is no longer also left loose at the
  end of the block.
- `test/review.test.mjs` asserts the new rule where it asserted the old one, and gains the
  case this came from: a second reviewer editing a paragraph the first had marked. An
  `in-turn` scenario joins the browser suite for the same thing through the editor itself.

## 0.9.0 — 2026-11-17

- **Merge reviews…** in the Compare tab: two people who reviewed the same document apart from
  each other, both sets of suggestions in one file with each attributed. Word calls it
  *Combine*. Both files reject to one original — that is what makes them mergeable, and the
  first thing it checks — so every suggestion can be placed by where it stands in that
  original rather than by where it sits in the file it arrived in.
- The names are asked for at the moment they can be known. An assistant signs where it leaves
  a comment and nowhere else, so half of what it changed comes back anonymous; but at the
  moment of merging you know which file came from whom, which is better evidence than a model
  remembering to sign. Anything already signed keeps its name, everything else is stamped with
  the name for its side, and the names offered are taken from the marks already in each file.
- Where both touched the same words, the first is kept and the second is written beside it as
  a comment saying what it would have done. CriticMarkup cannot nest, so two suggestions
  cannot cover one span; nothing is lost and nothing is invented, which is the same answer the
  blackline gives for a block it cannot mark. The count is reported when the result opens.
- Rejecting every suggestion gives back the document both reviews started from. That is put to
  the page's own parser before the result opens, and if it fails the result does not open.
  Accepting everything is deliberately not a claim: it would mean taking two people's
  suggestions at once, which is a document neither of them wrote. Two files that do not reject
  to the same text are refused with the reason.
- `test/merge.test.mjs` asserts it on ten cases — reviews that miss each other, a mark that
  already says who made it, the same phrase twice, one suggestion inside another's deletion,
  comments which consume nothing and so never conflict, two insertions at one point, an
  untouched copy, two files from different originals, a real document reviewed twice, and
  quoted text that would otherwise close the comment it is quoted in. A `merge` scenario joins
  the browser suite for the part that happens in the interface.

## 0.8.1 — 2026-11-17

Two things wrong with telling one reviewer from another, found by putting two of them in one
document and looking at it.

- Each author's colour is dealt from the circle rather than hashed onto it. Hashing gave the
  two reviewers of one document 96° and 117° — both green, which is no answer to "who wrote
  this". The names in the document are sorted and spaced evenly instead, so two are opposite
  and three a third of the circle apart, with the starting point taken from the first name so
  that different documents do not all open the same colours. A name's colour can move when
  another reviewer joins the document; telling people apart inside one document is what the
  colour is for.
- The author is in the same place on every row. It moved into the note when a suggestion had
  one, so the right edge of the rows — the one column an eye can run down — was blank for
  exactly the suggestions that had most to say.

## 0.8.0 — 2026-11-17

- `test/browser.test.mjs` — the checks that need a real browser, kept rather than thrown away.
  Eight scenarios: a file re-read when you click back to it, a selection inside a deletion, the
  **Delete** on a selection and the spacing it takes with it, the paragraph controls and what
  joining writes, the warning a blank line in a table gets while you type it, a comparison
  adopting the file it was made against, eight viewport widths in both modes, and
  `tools/panel.mjs` end to end including the token that guards its port. About a minute for all
  of it, or `node test/browser.test.mjs join widths` for some.

  These assert what the other three suites cannot see: whether a control is on screen, what a
  selection reaches, whether a click writes a file, whether the layout survives a panel's
  width. Most of what has broken in a week of use broke there rather than in the parser, and
  every one of these was written the day its bug was found and then thrown away — which is why
  the same ground had to be walked twice more.

  Playwright is the project's only dev dependency and is not required: without it the suite
  says so and exits 0, so `node test/*.test.mjs` stays green on a fresh clone. `CN_PLAYWRIGHT`
  and `CN_CHROME` point at an install elsewhere. The page is served or opened as it ships; the
  two scenarios that have to reach inside it write a copy to a temp directory with a hook
  appended, the same trick the node suites use. Nothing is added to the file that ships.

## 0.7.3 — 2026-11-17

- A panel with nothing in its body is drawn as a question and two buttons, sized to what it
  says. Given the full frame — a ruled header, a padded body holding nothing, a ruled footer
  on its own ground — a one-line question read as a dialog box that had lost its contents.
  The button under it says **Join**, not **Join anyway**, where there was nothing to warn
  about for the *anyway* to refer to.

## 0.7.2 — 2026-11-17

- The version stays in the status bar at every width, panel included. It was dropped below
  880 on the grounds that it is the least useful thing on a truncated line, which is true
  until the question you have at every republish is whether the page in front of you is the
  one you just pushed.
- Joining two blocks of the same kind asks with the question and nothing else — a title and
  **Cancel** / **Join**. The paragraph under it was something more to read before clicking
  the button you had already decided to click. The warning stays where there is something
  to warn about.

## 0.7.1 — 2026-11-17

- Joining asks first in every case, including two plain paragraphs where nothing can go
  wrong. The button is small and sits in the margin between every pair of blocks, so the cost
  of a stray click has to be a dialog rather than a changed document — Word makes you press
  backspace twice for the same reason. Where there is nothing to warn about the panel says
  so and nothing more.
- The controls between blocks are 15×12, about half the area they were.

## 0.7.0 — 2026-11-17

- **Any two blocks can be joined**, and any block can be split. Joining was offered only
  between two plain paragraphs, which is the one case where nothing can go wrong — and the
  reason the control was missing from whole documents, the tutorial included, where every
  paragraph sits beside a heading, a list or a table. The mark round-trips whatever is on
  either side of it; what differs is how Markdown then reads the result, and that is worth
  saying rather than deciding for someone. So the join happens, and where the result will not
  read the way it looks, a panel says what will happen first: a heading ends at its own line
  and will not merge; a table run on to the paragraph above loses its columns; text run on to
  a quotation is swallowed by it. Two plain paragraphs still join on one click.
- A blank line typed into a table, a list or a quotation warns under the text as you type it.
  The warning is there rather than in a dialog on the way out because committing happens
  whenever you click away, save, switch file or accept everything, and a modal that can fire
  at any of those moments is worse than the mistake it prevents. It arrives while there is
  still a cursor in the box.
- The controls between blocks are drawn like the ✓ and ✕ on a suggestion row — same size,
  same border, no fading — since they are read in the same glance and do the same kind of
  thing. Hovering colours them the way the row buttons are coloured: adding is green, taking
  away is red.
- **The version is in the status bar**, where it can be read without opening a pane. It was
  only in the documents pane's footer, which is shut in a panel and shut whenever anyone has
  folded it, and "is this the latest?" is a question that comes up at every republish.
- The tutorial gained a second paragraph, because it did not have two adjacent ones anywhere
  and so could never show a join at all. It now says what the **+** and **−** do and points at
  the pair to try them on.

## 0.6.1 — 2026-11-17

Both halves of why nobody found **join** the first time it existed.

- The controls between paragraphs stay on screen: a small **+** in every gap, and a **−**
  beside it where the two paragraphs can be joined. They were drawn only on hover, which kept
  the margin quiet at the cost of the one thing that matters for a control sitting between two
  paragraphs — you have to know it is there before you would think to look for it. Faint until
  the gap is hovered, so a long document does not turn into a column of buttons, and paired, so
  the two explain each other: **+** makes a paragraph here, **−** takes the break out between
  these two.
- Join is offered under a comment. It asked for the whole gap between two paragraphs to be
  plain text, and a comment left on the end of a paragraph sits in that gap — which ruled it
  out across most of a document that had actually been reviewed, which is every document this
  is for. Only the whitespace at the end of the gap has to be plain now, since that is all the
  mark goes around.

## 0.6.0 — 2026-11-16

The three edits a reviewer makes by hand that still meant retyping a paragraph.

- **Delete** joins Copy, Edit and Comment on the selection popover: it strikes the selected
  words where they stand, as an ordinary tracked deletion. Dropping two words from a sentence
  meant opening the block and retyping it, which is the long way round for the most common
  edit there is. The spacing goes with them the way the word diff does it — a deletion from
  the middle of a sentence takes the following space, one at the end takes the preceding one —
  so accepting leaves one space rather than two and rejecting puts the words back exactly.
  Offered wherever the offsets reach plain text, which is everywhere a comment can go, plus
  across a line break, since a newline inside a deletion is how a whole block is removed.

- **Join** sits in the gap between two paragraphs, where **+ new block** already was, and
  proposes making them one. Joining is deleting the break between them, and the break is two
  newlines: one stays outside the mark, because text outside a mark is the original and
  rejecting has to give both paragraphs back, and the other goes inside. What is left between
  them is a single newline, which is a soft wrap, which is one paragraph.

      first paragraph.\n{--\n--}second paragraph.

  That the mark holds one newline rather than a blank line is also what makes the join show at
  once: a mark whose text contains a blank line is given a block of its own, and this one is
  not — so the two paragraphs are drawn as the single paragraph they propose to become, with
  the struck break still in it. Offered only between two plain paragraphs with nothing but
  whitespace between them; anything else in that gap is a mark, and a mark inside a mark does
  not survive the parser.
- Splitting a paragraph already worked — type a blank line into a block and commit — but it
  drew as an all-but-empty **Replace** row with two coloured dashes above it, which told the
  reader nothing. A mark whose two sides hold only whitespace is not a wording change at all;
  it is the structure moving. Those are now called **Split** and **Join**, say what they do in
  the row, and draw as a pilcrow, struck or inserted, where the break is.

## 0.5.0 — 2026-11-16

Four things from an evening of real use, three of them about reading someone else's markup.

- **A replacement is diffed again when it is drawn.** One made in this editor is already as
  small as the change, because it came out of a word diff; one that arrived in a file need not
  be. An assistant asked to drop two words rewrote the clause around them, and the page struck
  all of the old beside all of the new — which tells the reader nothing about what moved, the
  one thing they are there to find out. Now the two sides are diffed at render time, inline and
  in the suggestion row, so a sixty-character replacement reads as
  *the force ~~actually required~~ at the collar*. The file is untouched: the mark is still one
  suggestion, taken or dropped whole, because that is what the file says and what accepting it
  will do. Where the two sides share almost nothing the clause really was rewritten, and two
  blocks of text read better than a speckle of struck and inserted words, so that is left alone.
- **Clicking back to an open file re-reads it.** A document already open was shown out of
  memory, which is right up to the moment the file changes underneath — and nothing locks a
  file, so another editor, a sync client, or the assistant that was just asked to rewrite it can
  have moved it on. Opening A, then B, then A again showed A as it was when first read, with no
  sign the file had changed, and a review done against that would have been saved back over the
  new version. The save-time check caught it, but only after the reading was wasted. If there
  are no unsaved changes the file is reloaded and says so; if there are, it says that too and
  leaves the choice to the save, which already knows how to offer it.
- **A selection inside a suggestion brings up the popover.** Only plain runs carry an offset
  into the source, so a selection lying entirely inside a deletion or a replacement mapped
  nowhere and nothing appeared at all — struck words could be copied with the keyboard and no
  other way. They can be copied from the popover now, with a line saying why a comment cannot
  anchor there.
- **Edit** joins Copy and Comment on the popover, and opens that block for editing. Reading a
  suggestion and wanting to rewrite the prose around it are a sentence apart, and the way there
  was to dismiss the selection and find the block again.
- The version under the README's title is checked against the page and the changelog. It sat at
  0.1.0 through three releases because nothing was watching it. The line claiming the Compare
  tab is read-only went the same way, two releases after it stopped being true.

## 0.4.0 — 2026-11-16

- `tools/panel.mjs <file>` opens a file for review in a browser and writes back what you
  decide. It is the host protocol's second host and the first meant for daily use, and it is
  the answer to a question the protocol left open: how an assistant that can run commands puts
  a particular file in front of you. `node tools/panel.mjs notes.md` is the whole of what you
  have to tell it.
- It serves the page on localhost rather than writing one into a temp folder, which is what
  closes the loop. A page served from localhost is a trusted origin, so the editor behaves as
  it does from a folder; and saving has somewhere to go, so what comes out of a review is the
  file on disk rather than a textarea to copy out of by hand. Any other page in the browser can
  reach a localhost port, so every request carries a token made at startup, the server binds to
  127.0.0.1 only, the path is fixed when the process starts — nothing the page says can change
  it — and the whole thing lives only as long as you are reviewing.
- The host warns before a close that would lose decisions. The page's own guard cannot fire for
  a frame its host tears down, which is the reason it reports `dirty` at all; this is the first
  host to use it for what it is for.

## 0.3.1 — 2026-11-16

Three things the first hour with a blackline found. All of them are about a document that is
not a file, which until now the tool had only one of — the tutorial — and never had to say so.

- A document that is no file is listed under **not saved to a file**, instead of sitting in the
  list looking exactly like the files around it. A blackline arrives there, and the first
  question it raised was whether it had already been written somewhere. It had not, and nothing
  but the list could say so before the reader went looking. The tutorial moves there too.
- **Save** works on one. It was disabled, because saving had meant "write the changes" and a
  document just opened has none — but with no file on disk there is always something to write,
  so it offers the dialog. The message when there is nothing to save no longer claims every
  such document is the tutorial.
- **Save as…** starts in the folder that is open. It was the one file picker in the page not
  going through the helper that sets this, so it opened wherever the browser last was —
  Documents — and a blackline made from a folder was offered a home beside nothing it belongs
  to, while the page held a handle on the right folder the whole time.
- **Make it the new &lt;file&gt;** asks first, and says what it is about to do: that it writes
  over that file on disk, that the older side is not touched whatever happens, and how many
  suggestions are still undecided and would go into the file as marks. It wrote immediately
  before, which is a lot to happen on the far side of a button whose predecessor only drew a
  comparison. Where there is no handle the browser's own dialog asks, so that one goes straight
  through.

## 0.3.0 — 2026-11-16

Two versions of a document, and the changes between them taken one at a time. The release
also moves the tool into a panel beside an assistant, which is where the last one decided it
belonged.

- **A blackline can become the new version of the file it was made against.** The strip above
  it offers **Make it the new &lt;file&gt;**: the document is handed that file's identity, and
  from then on it *is* that file — same handle, same row, ⌘S writes it. Reject the suggestions
  you want to put back, accept the rest, save, and what comes out is a new version rather than
  a revert to an older one, which is the whole difference. Prose is exactly the case where you
  keep one paragraph and return the next. The row the file was already open under is dropped
  on adoption, because two rows claiming one file is how a save quietly throws the other away;
  **Keep it separate** declines and leaves a third document for **Save as…**. Suggestions
  still open in the newer document are read as accepted, and the count is said out loud.

- **A comparison can be opened as suggestions** — Word's legal blackline, except that the
  result is an ordinary CriticMarkup file, so the next step is not reading a list of
  differences but deciding on them one at a time in the editor that is already open. Reject
  everything and you have the older version; accept everything and you have the newer. It
  opens unsaved and attached to no file, because a blackline is a third document rather than
  a new version of either side. Blocks are laid out the way this tool writes any document —
  one blank line between them — so rejecting gives the older version as the tool would have
  saved it, not a byte image of a file with four blank lines in a row; whitespace between
  blocks is deliberately not a suggestion, since marking it would put one between every pair
  of paragraphs and bury the rest.
- The file is put to the page's own parser before it opens, and does not open if it does not
  read back as both versions. That check is not a formality: it found three separate ways a
  mark can be swallowed, each of which would have written a file that read back as neither
  version while looking perfectly correct.
  - A mark inside an inline code span is not read as a mark at all — the parser blanks marks
    out before it looks for code spans, so the backticks close around the blank and protect
    what is left. A code span is now one token, so changing anything inside it replaces the
    whole span. This was a live bug in the editor too, not only in comparisons: it was
    reached by `test/review.test.mjs` losing a directory from its path.
  - A mark that opens on the line closing a fenced block is inside the fence, because a
    closing line may carry trailing text. A block added straight after a fence now takes its
    blank line on the right instead, which starts the mark on a line of its own.
  - A block that quotes CriticMarkup inside a code span cannot go inside a mark at all: the
    parser pairs an opening delimiter with the first closing one it meets, and that is the
    quoted one. There is no arrangement of marks that fixes it. Such a block is left at the
    older version with a note saying so, the count is reported, and where even the note will
    not parse — it lands on a fence's closing line — the notes are dropped and the count is
    the whole of the warning.
- Blocks in a run are merged rather than listed as every deletion and then every addition.
  The old order drew correctly but was not an order the newer version has, so accepting
  everything put the right blocks in the wrong places. A pair that crosses another is
  reported as a removal and an addition instead, because two blocks that swapped have no
  position both versions agree on.
- `test/blackline.test.mjs` asserts the round trip on every case that has broken: additions
  and removals at the top, the middle and the end, runs of both at once, lists, tables and
  fences, documents that are entirely new or entirely gone, and the blind spot above. The
  corpus it was developed against was every consecutive version of this project's own README
  and CHANGELOG out of git history — 69 comparisons, about a thousand suggestions written,
  four of which report a block they could not track.

- A layout for a side panel. Below 880 pixels the top bar folds to two rows — name, jumps and
  the write buttons above, views and the signing name below — and the status line to one row
  that truncates from the right, so what survives is the part worth reading. The label on the
  signing name goes, the "5 to review" count beside the file name goes because the status line
  below repeats it, and hosted, where there is one reviewer, the name goes with it. Below 700
  the tutorial strip goes too, which is where the two buttons it offers are also the two left
  in the bar. 880 is the width at which both panes have already given up their columns to
  become drawers: the layout has admitted there is no room beside the document, and the bar was
  the last thing still pretending otherwise. An assistant's side panel is around 780 wide,
  which a first attempt at this put on the wide side of the line and left wrapping into four
  rows. Into the bar goes `←  3 / 7  →`, which steps between blocks
  carrying suggestions and says where you are. Those jumps were in the outline pane, which a
  narrow layout is the first thing to throw away, and they are what the panel is for: the
  document becomes a queue of decisions rather than a page to scroll. Hosted at 420 pixels
  there are 124 pixels above the first line, where there were 199. A document scrolled to the
  end counts as being at its last suggestion — the last block of a short document cannot reach
  the top of the viewport, so the counter would otherwise stick partway and **next** would
  look broken.
- A pane that closed because the window was narrow opens again when it is not. The two panes
  were sized once at load and never reconsidered, so widening a side panel back out to a full
  window left both of them shut, with nothing to suggest that the two small buttons in the
  corner were what brought them back. Only the toggle writes a preference, so an absent one
  means the width decided and may decide again; a pane you closed yourself is never reopened
  over your head, and in a hosted panel the document list stays gone at any width, because
  there the host owns the file and the toggle is hidden.
- The `+ new block` buttons between paragraphs stay visible on touch screens rather than on
  narrow ones. Narrow is not the same as touch: a side panel on a desktop has a mouse, and had
  a dashed button hanging between every pair of paragraphs.
- The page can be handed a document by whatever opened it, and hand it back. Four messages —
  `ready`, `open`, `save`, `dirty` — carrying no credentials and touching no filesystem,
  because a page in a panel cannot be given a path: `showOpenFilePicker` needs a gesture and
  will not take a string, so there the file picker is not inconvenient, it is the wrong
  mechanism. `ready` is broadcast and says nothing about any document; everything after goes
  only to the origin the first `open` came from. `dirty` exists because the `beforeunload`
  guard does not fire reliably for an iframe a host tears down, so the page must be able to
  say it is holding decisions. While hosted the page hides the controls that would open or
  redirect a file — those are not useless but wrong, since opening another would leave Save
  returning something the host never asked for.
- Closing the documents pane no longer collapses the document. The panes were placed in the
  shell's grid by source order, so hiding one shifted the rest a column left: above 1,180
  pixels the outline took the document's column, and below that everything went to nothing.
  Shipped broken since the three-pane layout, and found only because a hosted page closes
  that pane deliberately — every browser test so far had left the panes as they load.
- The judge stops reporting density for documents under 800 characters, where marks per
  thousand says more about the arithmetic than about the document.
- A mark that changes a figure is told apart from one that changes a word. The inline mark
  gets a dashed amber outline, its row a **figure** tag, the status bar a count, and
  **Accept all** stops being one click: it says how many suggestions it is about to write,
  how many of those change a figure, and lists them. A changed digit is a claim about the
  world and a changed word is a choice about words; they were rendered identically and so
  got the same glance. An assistant returned a document with thirty-five numeric
  replacements, a dozen of them invented figures in the right shape, and every one was
  formally correct CriticMarkup — nothing but reading caught them, and nobody reads a
  hundred marks carefully. Deleting a number and inserting one both count, since both
  change what the document asserts; rewriting `$206` as `206 dollars` does not.

**Still not 1.0.** The file format has been stable since 0.1.0 and the invariant now holds
across whole documents rather than single blocks, which is the part that was missing. What
is still young is everything around it: the panel protocol has one host, written to test it,
and the three ways a mark can be swallowed were all found in one afternoon by pointing the
tool at this project's own history. A fourth is a reasonable thing to expect.

## 0.2.0 — 2026-11-13

Reviewing a document an AI changed, which is what the first version turned out to be for.
Three assistants were run against the prompt below and judged rather than read; the results
are in [docs/model-notes.md](docs/model-notes.md).

**Comparing two versions**

- **Compare** tab: diff the open document against another file, or an earlier version of it,
  rendered in the same marks the editor uses. Blocks are aligned by LCS before being diffed, so
  one inserted paragraph does not report the whole file as changed; rewritten blocks are
  recognised by word overlap rather than showing as an unrelated delete and insert; runs of
  untouched blocks collapse. Read-only for now. The other side is chosen from a dropdown of
  the open documents and the connected folder, or through **Browse…**, which opens a file
  dialog and so reaches a copy that lives nowhere near the folder you opened.
- `tools/history.mjs` exports a file's past versions into `history/` for the Compare tab, so
  git history is read by git rather than by a packfile parser in the browser.

**Reviewing**

- The cell editor turns the browser's spell checker back on. It holds prose — the marks are
  resolved away before the text reaches it — so underlines land on words rather than on
  CriticMarkup delimiters. The paste and export boxes, which hold raw markdown, keep it off.
- A selection can be copied. It could not be: the popover that opens on a selection focused
  its comment input, which collapsed the selection, so the copy shortcut had nothing to act on
  and the only way to lift text out of a document was to open the block for editing and copy
  from the textarea. The popover now asks first — Copy or Comment — and focuses nothing until
  Comment is chosen, which restores the shortcut by itself. Copying resolves the marks instead
  of yielding the rendered text, where a replacement reads as `threenineteen`, and it is
  offered for selections that cannot be commented on at all, which is most of the ones worth
  copying once a document has been marked up.

**Files**

- A save no longer overwrites a file that changed underneath it. Nothing locks a file the way
  Word does, and a browser cannot, so saving now reads the file back first and compares it
  with what was last read or written — content, not a timestamp, which for files this size
  neither misses a change nor invents one. If it moved, the write stops and offers **See what
  changed**, which opens the on-disk version in the Compare tab as the older side, so the diff
  reads as what overwriting would do; **Save as…**; or **Overwrite**. Previously two tabs on
  one file meant the second save silently destroyed the first.
- The page now carries its own document head — doctype, `<meta charset="utf-8">`, viewport.
  It had none: the artifact host wraps uploads in a skeleton and macOS Chrome guesses UTF-8
  for local files, so both environments hid it. Downloaded and opened from disk, which is
  what the README tells people without git to do, the file rendered in quirks mode and left
  the encoding to the browser's guess — on a Windows machine with a CJK locale that guess is
  GBK, and every `→`, `‡` and Chinese character in the document becomes mojibake. Leaving
  quirks mode shifts content about 3px; nothing else moves.
- Saving works from a hosted copy in browsers without the File System Access API. The download
  path tested for `file://` or localhost by name, so a Firefox or Safari visitor to a project
  page was offered Copy and nothing else; it now asks the browser whether the origin is
  trusted. An `index.html` redirects to the tool, since GitHub Pages serves the site root.

**Working with an AI**

- README gains a prompt for having an AI mark a document up in CriticMarkup, and the one
  check worth doing on what comes back: the **Original** view should read as the document you
  started with, because an edit made outside a mark destroys the original silently. The prompt
  is tested rather than asserted — its output is parsed by the real page and asserted to
  reject back to the source file byte for byte.
- `tools/check-markup.mjs` judges a document an assistant marked up: it asserts that rejecting
  every suggestion reproduces the original byte for byte, and names the rule behind a failure
  rather than printing a diff — rewrapped text, a newline outside a mark, CJK spacing padded,
  an excerpt in place of the document. It runs the page's own parser, so what the tool accepts
  is the definition of correct, and it exits non-zero, so comparing assistants on one document
  is a loop rather than a reading exercise. The silent failures are the point: a paragraph
  quietly rewrapped still renders correctly and still carries its marks, and has taken the
  original with it.
- The judge measures rule 3 by how much of a replacement is identical on both sides, not by
  how long the mark is. A replacement that keeps 37 of its 47 characters the same to change
  two words is mostly ballast, and the page strikes the whole old text beside the whole new
  one — it word-diffs only while you are editing — so the reader is left hunting. Length
  could not see this: the mark was 88 characters against a 400-character threshold.
- `docs/model-notes.md` records how each assistant does at the prompt, starting with a
  calibration run whose only claim is to show what a clean result looks like. Using the judge
  on real output corrected two of its own metrics: granularity was counting comment length, so
  a thorough note read as a coarse edit, and the coarseness warning fired on a legitimately
  inserted paragraph — a paragraph added or removed is one mark because there is nothing inside
  it to diff, and only a paragraph swapped hides which words moved.

**Finding your way in**

- The tutorial says that it is one, and the two ways out of it are a row of buttons above the
  document rather than only in a side pane a first-time reader has no reason to have looked
  at. Both disappear once a real file is open.
- README opens with a recording of the loop it describes — edit a paragraph as prose, watch
  the word diff form under the editor, commit, accept.
- A social preview card, so a link to the repository stops rendering as GitHub's grey default,
  with the page that generates it committed beside it — the card carries the project URL and
  would go stale with no way to remake it.
- README gains a **To do** section recording what is planned and what makes each piece hard,
  and a **Why** that starts from the case this tool exists for: an AI edits a Markdown document
  and a human has to see what it changed.
- **To do** records the direction the day arrived at: a panel beside an assistant, which needs
  the document handed in and out through whatever opened the page, because a browser page
  cannot be given a path. The entry that asked whether AI belonged inside the editor is marked
  decided against, with the reason — the tool wants to be inside an assistant rather than host
  one, and that inversion dissolves the credential problem instead of working around it.

**Fixed**

- Fixes a parser bug the compare work surfaced, latent in the editor all along: a mark whose
  text contains one backtick — which a diff produces as soon as formatting changes — left a
  stray backtick that paired with the next one in the document, and the inline-code span that
  resulted swallowed the following mark. Code spans and fences are now found on a copy with
  marks blanked out.

**Still not 1.0**, and for a new reason. The file format was already stable and still is;
what moved is the shape of the thing around it. This release learned that the tool belongs
in a panel beside an assistant rather than holding one, and nothing of that is built yet.
## 0.1.0 — 2026-11-12

First tagged version. Usable end to end: open a folder, review and edit its markdown,
save in place.

**Reviewing**

- Every markdown block is a cell. Click one to edit its text as plain prose; a word-level
  diff (character-level for CJK) works out what changed and records it as CriticMarkup.
  Opening another cell commits the one you were in, `Esc` discards.
- Edits are diffed against the **original**, not against the previous edit, so changing the
  same sentence repeatedly yields one clean mark rather than nested layers.
- Accept or reject each suggestion; both write straight to the source, and `⌘Z` undoes
  anything, 80 steps deep.
- Select a phrase to comment on it. Click any comment to edit it; empty it to remove it.
  Comments keep their author across edits.
- `+ new block` between cells; clearing a cell deletes that block as a tracked deletion.
- Three views: marked up, original, final. Original and Final hide the suggestion rows —
  without the inline marks a row reading "comma → period" has nothing to point at — and put
  a numbered flag on the rail instead, which returns to Marked up and lands on the block.
- Outline on the right, tracking scroll position, with jumps between touched blocks.

**Files**

- **Open folder** shows a collapsible tree: subfolders start collapsed, carrying the number
  of files and of open suggestions rolled up from their subtree. **Open file** takes one file
  on its own. A file opened or saved inside the connected folder stays in folder mode.
- Folder handles are kept in IndexedDB, so a reload offers the folder again and one click
  re-grants permission. The eight most recent folders stay listed in both modes.
- `⌘S` writes the open file in place, and is disabled when there is nothing to write — the
  open editor counts, so it does not grey out mid-edit. `Save as…` adopts the new file, and
  when it lands inside the connected folder the tree and the path follow it.
- Browsers never reveal absolute paths. When the tool runs as a local file and the folder you
  picked is the one it sits in, the page's own location supplies the prefix and the title bar
  shows a real path; otherwise it shows the path relative to the folder rather than guessing.

**The invariant**

For any block, rejecting every suggestion reproduces the original byte for byte, and
accepting every suggestion reproduces the edited text. Two test files assert it against the
real page — `review.test.mjs` for the cases that have broken before, `documents.test.mjs` for
whole documents under `samples-local/`.

**Browsers**

Folder mode needs Chromium (Chrome, Edge): the File System Access API exists nowhere else.
Elsewhere the page falls back to a file input and a download, and survives `localStorage`
being refused outright. CRLF files are saved back as CRLF, paths render as `C:\…` on Windows,
and key hints say Ctrl off the Mac.

**Known limits**

Code blocks are not tracked, a comment selection cannot span a mark or a line break,
accepting is the destructive step, re-editing a block moves its comments to the end, tables
are edited as markdown source, and there is no real-time collaboration.

**Not 1.0 because** the file format is stable — it is plain CriticMarkup, readable by other
tools — but this tool's own shape is young: the editing model was rebuilt three times in its
first week, and it has not yet been used by anyone but its author.
