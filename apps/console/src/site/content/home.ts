export const HOME = {
  keyword: "ai that makes phone calls for you",
  title: "Bluebox | AI that makes phone calls for you, in your voice",
  description:
    "Hate making phone calls? Tell Bluebox what you need. It calls, talks in your own voice, and tells you what they said. Your first 15 minutes are free.",
  headline: "Never make a phone call again.",
  sub: "Tell Bluebox what you need. It calls, talks in your voice, and tells you what they said.",
  promise: "15 minutes free",
  example: {
    ask: "Call Dr. Patel's office and move my cleaning to next Friday afternoon.",
    who: "Dr. Patel's office",
    number: "(415) 555-0134",
    said: [
      { you: true, words: "Hi, could I move my cleaning to next Friday afternoon?" },
      { you: false, words: "Sure. We have 3:30 open." },
      { you: true, words: "3:30 works. Thank you!" },
    ],
    answer: "Done. Your cleaning is now Friday at 3:30 pm.",
  },
} as const;

export const BLOG = {
  title: "The Bluebox blog | Phone calls, without the dread",
  description:
    "Researched, practical guides for people who would rather not call: finding medication, booking tables, beating hold music, and what AI callers can do.",
  headline: "Phone calls, without the dread",
} as const;
