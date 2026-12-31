import type { Post } from "../types.ts";

export const post: Post = {
  slug: "can-ai-make-restaurant-reservations",
  market: "restaurant-reservations",
  keyword: "can ai make restaurant reservations",
  title: "Can AI Make Restaurant Reservations? What Works in 2026",
  description:
    "Yes, in two ways: online through booking platforms, and by phone. Here is what exists, where it stops, the rules on bots, and a phone script.",
  date: "2026-12-30",
  summary:
    "Yes. AI assistants can find and book tables through platforms like OpenTable and Resy, and some tools can phone a restaurant for you. The limits are restaurants that are not on any platform, bookings that need a card, and laws against reselling tables.",
  body: [
    { h2: "Can AI make a restaurant reservation?" },
    {
      p: "Yes, with limits. There are two routes. The first is online: an assistant searches booking platforms for open times and either books the table or hands you a link to finish. The second is the telephone: software calls the restaurant and asks a person for a table. The online route is fast when the restaurant is on a platform. The phone route is the only one that reaches a restaurant that is not.",
    },
    {
      p: "Neither route can create a table that does not exist. If a place is full on Saturday at 8, an assistant gets the same answer you would.",
    },
    { h2: "What AI assistants can book online today" },
    {
      p: "[Google added restaurant search](https://blog.google/products/search/ai-mode-agentic-personalized/) with live availability to AI Mode in Search in August 2025. Its announcement said the feature looks across booking platforms, shows a list of open times, and links you to the booking page to finish. It named OpenTable, Resy and Tock among its partners, and at launch it was limited to paying subscribers in the US. In April 2026 [Google announced the same kind of feature](https://blog.google/company-news/inside-google/around-the-globe/google-europe/united-kingdom/ai-mode-restaurants-uk/) for the UK, again with links to booking partners.",
    },
    {
      p: "ChatGPT added reservations in August 2026. [OpenAI's help page says](https://help.openai.com/en/articles/9237897-chatgpt-search) it can show times from OpenTable, Resy or Yelp, depending on the restaurant, and can complete some bookings in the chat. The same page lists the gaps: it does not change, cancel or display existing reservations, and a booking that needs a credit card is finished with the provider. It also says Resy bookings are available in the United States only.",
    },
    {
      p: "The common thread is that these tools book what the platforms list. They are a faster front door to the same inventory you would see in the OpenTable or Resy app.",
    },
    { h2: "Can AI call a restaurant for you?" },
    {
      p: "Yes. [Google showed this first in May 2018](https://research.google/blog/google-duplex-an-ai-system-for-accomplishing-real-world-tasks-over-the-phone/) with Duplex, a system built to hold a phone conversation for narrow tasks such as booking an appointment. [Google's help page for business owners](https://support.google.com/business/answer/7690269?hl=en) now lists the automated calls a business may receive: booking appointments with details such as time and party size, checking restaurant wait times, and confirming prices and availability. That page says the calls are available in most US states and that a business can opt out.",
    },
    {
      p: "In July 2025 [Google began rolling out a calling feature](https://techcrunch.com/2025/07/16/google-rolls-out-ai-powered-business-calling-feature-brings-gemini-2-5-pro-to-ai-mode) in Search to US users. TechCrunch reported that it phones local businesses to ask about pricing and availability, and that each call starts by saying it is an automated system calling from Google on behalf of a user. Separate apps also place calls on your behalf to a number you choose. Check what any of them say at the start of the call. A caller that announces it is an AI is the honest kind. Google's Gemini app can place such calls too, and [our guide to Google's calling features](/blog/can-google-ai-make-a-call) lists what each one needs.",
    },
    { h2: "Why the phone still matters for restaurants" },
    {
      p: "Plenty of restaurants are on no booking platform at all. Some small places keep their own book. Others may hold tables back for callers. And some requests never fit a web form: a party of nine, a birthday cake, a wheelchair-accessible table, a question about a nut allergy. For those, someone has to talk to the host, and it helps to call outside the lunch and dinner rush.",
    },
    { h2: "Are reservation bots legal?" },
    {
      p: "This is a different thing from asking an assistant to book your own dinner. Reservation bots grab tables at popular restaurants the moment they are released so that someone can resell them. In [the New York governor's 2024 announcement](https://www.governor.ny.gov/news/bon-appetit-governor-hochul-signs-legislation-cracking-down-black-market-restaurant), the state restaurant association said bots had been hoarding reservations and selling them for a profit.",
    },
    {
      p: "New York acted first. On December 19, 2024, Governor Kathy Hochul signed a bill, called the Restaurant Reservation Anti-Piracy Act by its Assembly sponsor, that bars third-party reservation services from arranging unauthorized reservations. A February 2025 [summary by the law firm Holland & Knight](https://hklaw.com/en/insights/publications/2025/02/new-york-curbs-scalping-of-restaurant-reservations) says the law took effect on February 17, 2025, covers listing or selling reservations on a website or app without a written agreement with the restaurant, and allows civil penalties of up to $1,000 per violation per day.",
    },
    {
      p: "The law is aimed at marketplaces, not at a person booking a table to eat at. Rules differ by state and can change, and this is not legal advice. A simple test is useful anywhere: book only for yourself, and never sell a table.",
    },
    { h2: "Reservation etiquette when an AI books for you" },
    {
      ul: [
        "Use your real name and a phone number you will answer. The restaurant may call to confirm.",
        "Book one table, not three options at three places for the same night.",
        "Cancel as soon as your plans change. An empty table costs a small restaurant real money.",
        "Say the true party size. Adding two people at the door is harder than it looks.",
        "Mention allergies, a stroller or a wheelchair when booking, not on arrival.",
        "If the host would rather speak to you directly, call back yourself.",
      ],
    },
    { h2: "A phone script for booking a table" },
    {
      p: "Whether you call or an assistant calls, the host needs the same things in the same order. Write them down first.",
    },
    {
      ol: [
        "Greeting and purpose: Hi, I would like to make a reservation, please.",
        "Date, time and size: For four people this Friday, the 8th, at 7:30.",
        "A fallback: If 7:30 is taken, anything between 7 and 8:30 works.",
        "Name and number: It is under Dana Reyes, R-E-Y-E-S. My number is 555-0142.",
        "Special requests: One guest uses a wheelchair, and one has a shellfish allergy.",
        "Confirm: So that is four people, Friday at 7:30, under Reyes. Is there a deposit or a cancellation policy?",
        "Close: Thank you. See you Friday.",
      ],
    },
    {
      p: "To cancel, keep it shorter: I have a reservation tonight at 8 under Reyes for four, and I need to cancel. Sorry for the short notice.",
    },
    { h2: "Or let Bluebox make the call" },
    {
      p: "Bluebox is one of the apps that phones for you. You type what you need, such as a table for four on Friday at 7:30 under your name. Bluebox calls the restaurant, does the talking, and tells you what was said. Every call opens by saying it is an AI assistant calling on your behalf. You can use your own cloned voice or a ready-made one. It makes one call at a time, in English, to the number you choose, and the first 15 minutes of calling are free.",
    },
  ],
  faq: [
    {
      q: "Can ChatGPT make a restaurant reservation?",
      a: "For some restaurants, yes. OpenAI's help page says ChatGPT can show times from OpenTable, Resy or Yelp and complete some bookings in the chat. It cannot change or cancel a reservation, and bookings that need a credit card are finished with the provider.",
    },
    {
      q: "Can Google make a reservation for me?",
      a: "Google's AI Mode can search booking platforms for open tables and link you to the booking page. Google also places automated calls to businesses for some tasks, in most US states. Availability depends on your country, your account and the restaurant.",
    },
    {
      q: "What if the restaurant only takes reservations by phone?",
      a: "Then an online assistant cannot help, because there is nothing listed to book. You can call yourself using the script above, or use a tool that places the phone call for you and says it is an AI.",
    },
    {
      q: "Is it illegal to use a bot to get a reservation?",
      a: "Booking your own table is not what the laws target. New York's 2024 law bars third-party services from listing or selling reservations without the restaurant's written agreement. Other places have their own rules, so check locally. This is not legal advice.",
    },
    {
      q: "Do restaurants mind getting a call from an AI?",
      a: "It varies. Some hosts are happy to take any clear booking, and some prefer a person. A call that says up front it is an AI lets the host choose. If they ask for you, call back yourself.",
    },
  ],
  sources: [
    {
      name: "Google: AI Mode in Search gets new agentic features and expands globally",
      url: "https://blog.google/products/search/ai-mode-agentic-personalized/",
    },
    {
      name: "Google: Booking restaurants in the UK just got easier with AI in Search",
      url: "https://blog.google/company-news/inside-google/around-the-globe/google-europe/united-kingdom/ai-mode-restaurants-uk/",
    },
    {
      name: "OpenAI Help Center: Searching the web with ChatGPT",
      url: "https://help.openai.com/en/articles/9237897-chatgpt-search",
    },
    {
      name: "Google Research: Google Duplex, an AI system for accomplishing real-world tasks over the phone",
      url: "https://research.google/blog/google-duplex-an-ai-system-for-accomplishing-real-world-tasks-over-the-phone/",
    },
    {
      name: "Google Business Profile Help: About automated calls and texts from Google to your business",
      url: "https://support.google.com/business/answer/7690269?hl=en",
    },
    {
      name: "TechCrunch: Google rolls out AI-powered business calling feature",
      url: "https://techcrunch.com/2025/07/16/google-rolls-out-ai-powered-business-calling-feature-brings-gemini-2-5-pro-to-ai-mode",
    },
    {
      name: "New York Governor's Office: Governor Hochul signs legislation cracking down on the black market for restaurant reservations",
      url: "https://www.governor.ny.gov/news/bon-appetit-governor-hochul-signs-legislation-cracking-down-black-market-restaurant",
    },
    {
      name: "Holland & Knight: New York curbs scalping of restaurant reservations",
      url: "https://hklaw.com/en/insights/publications/2025/02/new-york-curbs-scalping-of-restaurant-reservations",
    },
  ],
};
