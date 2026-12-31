/** A small invented vault. Each entry has the text before and after the work of an "agent". */
export const notes: Record<string, {before: string; after?: string}> = {
  "Projects/Website relaunch.md": {
    before: `# Website relaunch

Launch date: 14 March
Budget: 4,000 EUR

The new site replaces the old one in one step.
The blog stays, and old links must continue to work.

## Tasks

- [x] Choose the hosting
- [ ] write the landing page
- [ ] Check the contact form
- [ ] Ask Maria for the new photos

## Decisions

We use the same colours as in the printed catalogue.
The shop page comes later, after the summer.

## Open questions

Who answers the messages from the contact form?
`,
    after: `# Website relaunch

Launch date: 14 April
Budget: 4,000 EUR

The new site replaces the old one in one step.
The blog stays, and old links must continue to work.

## Tasks

- [x] Choose the hosting
- [ ] Write the landing page
- [ ] Check the contact form on a phone and on a computer
- [ ] Ask Maria for the new photos

## Decisions

We use the same colours as in the printed catalogue.
The shop page comes later, after the summer.

## Open questions

Who answers the messages from the contact form?
Do we need a page in a second language?
`,
  },
  "Projects/Newsletter.md": {
    before: "# Newsletter\n\nOne letter each month.\n\n- topic: spring garden\n- length: one page\n",
    after: "# Newsletter\n\nOne letter each month, on the first Monday.\n\n- Topic: spring garden\n- Length: one page\n- Photo: the new greenhouse\n",
  },
  "Projects/Garden shed.md": {
    before: "# Garden shed\n\nWood: larch\nRoof: tin\n\nBuild it in may.\n",
    after: "# Garden shed\n\nWood: larch\nRoof: tin\n\nBuild it in May.\n\nSee also: [[Tools to buy]]\n",
  },
  "Meetings/Planning.md": {
    before: "# Planning\n\n- Anna: catalogue\n- Tom: photos\n\nNext meeting: Tuesday\n",
    after: "# Planning\n\n- Anna: catalogue, first draft on Friday\n- Tom: photos\n\nNext meeting: Tuesday, 10:00\n",
  },
  "Reading/How to take notes.md": {
    before: "# How to take notes\n\nWrite one idea in one note.\nConnect the notes with links.\n",
    after: "---\ntags: [reading, notes]\n---\n# How to take notes\n\nWrite one idea in one note.\nConnect the notes with links.\n",
  },
  "Reading/Books for winter.md": {
    before: "# Books for winter\n\n1. The long walk\n2. a history of maps\n3. Small rivers\n",
    after: "# Books for winter\n\n1. The long walk\n2. A history of maps\n3. Small rivers\n4. The night train\n",
  },
  "Inbox/call.md": {
    before: `# Call with the print shop

They can print 500 copies of the catalogue in nine days.
The paper is the same as last year, but the cover is thicker.
We send the final file as a PDF with the fonts included.
They deliver to the office on a weekday before noon.
The price includes one printed sample, which we check together.
`,
  },
};

export const renamed = {from: "Inbox/call.md", to: "Meetings/Call with the print shop.md"};
