import type { Post } from "../types.ts";

export const post: Post = {
  slug: "google-duplex-alternative",
  market: "restaurant-reservations",
  keyword: "google duplex alternative",
  title: "Google Duplex Alternative: What to Use Now",
  description:
    "Google Duplex now makes calls inside the Gemini app. Here is who can use it, where it stops, and which services phone a business for you when it does not fit.",
  date: "2026-12-31",
  summary:
    "Google Duplex did not go away. Since November 2026 it makes calls inside the Gemini app. Look for an alternative if Gemini does not cover your country, your state or the business, if the call needs health details, or if you want it made in your own voice.",
  body: [
    { h2: "What happened to Google Duplex?" },
    {
      p: "Google showed Duplex in May 2018. [The first announcement](https://research.google/blog/google-duplex-an-ai-system-for-accomplishing-real-world-tasks-over-the-phone/) described a system for narrow jobs over the phone, such as booking a hair salon or a restaurant, and said plainly that it could not hold general conversations.",
    },
    {
      p: "It kept working behind other Google products. On November 20, 2026 [Google wrote](https://research.google/blog/how-google-duplex-evolved-to-also-call-businesses-for-you-in-gemini/) that it had launched Duplex in Tasks in the Gemini app, where it can call businesses for you. Google says the newer system follows a free-text description of the task instead of a fixed list of tasks.",
    },
    {
      p: "So the first alternative to the old Duplex is Google's own successor. Check that one before you pay for anything.",
    },
    { h2: "Where Google's version stops" },
    {
      p: "[Google's help page for calls in the Gemini app](https://support.google.com/gemini/answer/18961634?hl=en) lists the conditions. We read it on December 31, 2026.",
    },
    {
      ul: [
        "You must be 18 or over, signed in to a personal Google Account, with your device set to English, in the United States, Canada, Australia or New Zealand.",
        "It calls US phone numbers of US businesses that Google has verified. It does not call a number that is not one of those.",
        "It does not call businesses in Louisiana, Indiana, Minnesota or Montana. Google gives state regulations as the reason.",
        "There is a daily limit on calls. The page does not say how many.",
        "It will not make payments or share health information, card numbers or passwords on a call.",
        "If the business asks for something outside the plan you approved, Gemini ends the call and tells you.",
      ],
    },
    {
      p: "The version for Pixel phones is separate. [Google's Pixel page](https://support.google.com/gemini/answer/18336420?hl=en) says it calls from your own number, works through phone menus and waits on hold, and that it needs a Pixel 10 or 11 with a US SIM card and a Google AI subscription.",
    },
    { h2: "Google Duplex and the alternatives compared" },
    {
      p: "We make Bluebox, so weigh this as a comparison by a competitor. The facts come from each company's own page, read on December 31, 2026.",
    },
    {
      table: {
        head: ["Service", "Who it can call", "Price we read", "Whose voice", "Hold and phone menus"],
        rows: [
          ["Duplex in the Gemini app", "US businesses verified by Google, except in some states", "No charge named, daily limit", "An assistant from Google", "Not stated"],
          [
            "KallyAI",
            "US businesses",
            "[$1 trial, then from $19 a month for 200 credits](https://kallyai.com/ai-makes-calls-for-you)",
            "An AI voice",
            "Both",
          ],
          [
            "Voyp",
            "Numbers in many countries",
            "[100 credits for $1.49. A US or Canada call uses 5 a minute](https://www.voyp.app/)",
            "Ready-made voices",
            "Not stated in detail",
          ],
          [
            "iAllo",
            "The number you give it. Countries not stated",
            "[2 calls free, then $0.99 a call](https://iallo.io/pricing/)",
            "Not stated",
            "Both, included in a call",
          ],
          [
            "OsmO",
            "Businesses in the US, Canada, UK, Australia and India",
            "[$11.99 a month on iPhone, from $9.99 on Android](https://getosmo.app/pricing.html)",
            "[A copy of your own](https://getosmo.app/features/custom-voice.html), or a ready-made one",
            "Says it waits on hold",
          ],
          [
            "Bluebox (ours)",
            "Ordinary US and Canada numbers that you type",
            "First 15 minutes free, then by the minute. See [our prices](/#pricing), which also say whether the service is open",
            "A copy of your own, or a ready-made one",
            "Neither",
          ],
        ],
      },
    },
    {
      p: "This is a short list. [Our comparison of the assistants](/blog/ai-that-makes-phone-calls-for-you) covers more services and what to check before you trust one.",
    },
    { h2: "Which alternative fits your call" },
    {
      ul: [
        "The place is in a state or a country where Gemini does not call: use a service that dials the number you type, and check its country list.",
        "The business is small and Google has not verified it: the same answer.",
        "You expect a menu or a long hold: KallyAI and iAllo say they handle both. Bluebox does not.",
        "You want the call to sound like you: OsmO and Bluebox both offer a copy of your own voice.",
        "You only want a price from several shops nearby: Google Search has a separate feature for that. See [what Google's AI can call about](/blog/can-google-ai-make-a-call).",
        "The restaurant takes online bookings: use the booking page. No call is faster than no call.",
      ],
    },
    { h2: "What a business hears" },
    {
      p: "Duplex drew criticism early on because it sounded human and people feared being misled. [TechCrunch wrote](https://techcrunch.com/2025/07/16/google-rolls-out-ai-powered-business-calling-feature-brings-gemini-2-5-pro-to-ai-mode) that after the backlash Google said its AI would identify itself. Gemini now starts every call by saying it is an AI assistant from Google on a recorded line.",
    },
    {
      p: "Expect some businesses to hang up anyway. That can happen with any AI caller, ours included. Give a real name and a number for a callback, keep the request to one thing, and be ready to call yourself if the person asks for you.",
    },
    { h2: "How to write the request" },
    {
      p: "Whichever service you use, the request decides how the call goes. Cover five things.",
    },
    {
      ol: [
        "Who to call: the name of the business and its number.",
        "What you want: a table for four this Friday at 7:30.",
        "What you would also accept: anything between 7 and 8:30.",
        "The name to use, and how to spell it.",
        "What it must not agree to: no deposit, no change of day.",
      ],
    },
    { h2: "Or let Bluebox make the call" },
    {
      p: "With Bluebox you type the number and the errand on the website. It calls, does the talking and tells you what was said. It sounds like you: record a short sample once and agree to the copy, or pick a ready-made voice. Every call opens by saying it is an AI assistant calling on your behalf and that the call is recorded.",
    },
    {
      p: "It makes one call at a time to one number, in English, in the US and Canada, for up to 30 minutes. It does not wait on hold, work through a phone menu or answer incoming calls, so it fits places where a person picks up.",
    },
  ],
  faq: [
    {
      q: "What is Google Duplex?",
      a: "Google's technology for holding a phone conversation to get a task done, such as booking a table. Google announced it in 2018 and says it now also runs in the Gemini app.",
    },
    {
      q: "Is Google Duplex still available?",
      a: "Yes, under another name. Google said in November 2026 that Duplex now makes calls inside Tasks in the Gemini app. The help page lists the countries, states and accounts it works for.",
    },
    {
      q: "Can I use Google Duplex without a Pixel phone?",
      a: "Yes. The Gemini app and the Gemini website can call businesses without a Pixel. The separate Pixel feature calls from your own number and needs a Pixel 10 or 11.",
    },
    {
      q: "Which Google Duplex alternative uses my own voice?",
      a: "OsmO and Bluebox both offer a copy of your own voice for calls, and a few other services do too. Use only your own voice.",
    },
  ],
  sources: [
    {
      name: "Google Research: Google Duplex, an AI system for accomplishing real-world tasks over the phone (May 8, 2018)",
      url: "https://research.google/blog/google-duplex-an-ai-system-for-accomplishing-real-world-tasks-over-the-phone/",
    },
    {
      name: "Google Research: How Google Duplex evolved to also call businesses for you in Gemini (November 20, 2026)",
      url: "https://research.google/blog/how-google-duplex-evolved-to-also-call-businesses-for-you-in-gemini/",
    },
    { name: "Google: Ask Gemini to make phone calls to businesses", url: "https://support.google.com/gemini/answer/18961634?hl=en" },
    { name: "Google: Ask Gemini to handle your everyday phone calls on your Pixel phone", url: "https://support.google.com/gemini/answer/18336420?hl=en" },
    { name: "KallyAI: AI assistant to make calls", url: "https://kallyai.com/ai-makes-calls-for-you" },
    { name: "Voyp: Home page and prices", url: "https://www.voyp.app/" },
    { name: "iAllo: Pricing", url: "https://iallo.io/pricing/" },
    { name: "OsmO: Pricing", url: "https://getosmo.app/pricing.html" },
    { name: "OsmO: Custom Voice", url: "https://getosmo.app/features/custom-voice.html" },
    {
      name: "TechCrunch: Google rolls out AI-powered business calling feature (July 16, 2025)",
      url: "https://techcrunch.com/2025/07/16/google-rolls-out-ai-powered-business-calling-feature-brings-gemini-2-5-pro-to-ai-mode",
    },
  ],
};
