import type { Post } from "../types.ts";

export const post: Post = {
  slug: "can-google-ai-make-a-call",
  market: "quotes",
  keyword: "can google ai make a call for me",
  title: "Can Google AI Make a Call for Me? What Works Where",
  description:
    "Yes. Google has three features that phone a business for you: in the Gemini app, on Pixel phones and in Search. Who can use each one, and what it will not do.",
  date: "2026-12-31",
  summary:
    "Yes. The Gemini app can phone US businesses that Google has verified, a Pixel 10 or 11 can call from your own number, and Google Search can ask nearby businesses for prices. Each has its own rules on country, account and type of call.",
  body: [
    { h2: "Can Google's AI make a phone call for you?" },
    {
      p: "Yes, in three different places, and they are easy to confuse. One lives in the Gemini app and on its website. One is only for newer Pixel phones. One is a button in Google Search that collects prices. We read Google's help pages for all three on December 31, 2026. Google changes these features often, so the links below are worth a second look.",
    },
    {
      table: {
        head: ["Feature", "What you need", "What it does", "What it calls"],
        rows: [
          [
            "Calls in the Gemini app",
            "Age 18 or over, a personal Google Account, English. US, Canada, Australia or New Zealand",
            "Asks questions, and books or changes appointments and reservations",
            "US businesses that Google has verified",
          ],
          ["Call for me on Pixel", "Pixel 10 or 11, a US SIM card, a Google AI subscription, the beta Phone app", "The same, from your own number, with phone menus and hold", "US numbers"],
          ["Have AI check pricing in Search", "Age 18 or over, signed in, in the US, English", "Asks several nearby businesses for prices and availability and emails you", "Local services Google supports"],
        ],
      },
    },
    { h2: "How to have Gemini call a business" },
    {
      p: "[Google's help page](https://support.google.com/gemini/answer/18961634?hl=en) gives the steps. They work in the mobile app and at gemini.google.com, so you do not need a Pixel phone.",
    },
    {
      ol: [
        "Open Gemini, start a new chat and choose Task.",
        "Say who to call and what you want, with dates, times and what you would accept instead.",
        "Check the summary. It shows the number and the details Gemini will share, such as your name.",
        "Choose to call now, or when the business opens.",
        "Read the summary and the transcript in the chat afterward.",
      ],
    },
    {
      p: "The call comes from a Google number, not yours, and opens by saying that an AI assistant from Google is calling on a recorded line.",
    },
    { h2: "What Gemini will not do on a call" },
    {
      ul: [
        "Call businesses in Louisiana, Indiana, Minnesota or Montana, or in Quebec. Google names state regulations as the reason for the four states.",
        "Call emergency services.",
        "Pay, or share a card number, a password, a social security number or health information.",
        "Sell anything.",
        "Go past the plan. If the business asks for something you did not cover, Gemini ends the call and tells you.",
        "Call without limit. There is a daily cap, and Google does not publish the number on that page.",
      ],
    },
    {
      p: "The rule on health information matters more than it looks. It can stop a call to a pharmacy or a clinic, which is exactly the call many people want to hand over.",
    },
    { h2: "What the Pixel version adds" },
    {
      p: "[Google's Pixel page](https://support.google.com/gemini/answer/18336420?hl=en) says this version can work through phone menus and wait on hold. It uses your own phone number and your carrier's rates, shows a live transcript, and lets you take over the call. Google was still rolling it out in steps when we read the page, so having the right phone may not be enough. [TechCrunch reported in September 2026](https://techcrunch.com/2026/09/24/google-tests-letting-gemini-make-phone-calls-initially-for-us-pixel-owners/) that Google calls it an experiment.",
    },
    { h2: "Can Google AI call businesses for quotes?" },
    {
      p: "Yes, for some services. Search for something like an auto repair shop, a hair salon or a pet groomer and look for the button Have AI check pricing. You fill in a short form, Google calls several businesses near you and sends the answers by email. [Google's help page](https://support.google.com/websearch/answer/16421135?hl=en) says it takes about 30 minutes, that the service does not make a booking, and that your name may be shared with the businesses.",
    },
    {
      p: "It is a good fit when any nearby shop will do. It is a poor fit when you want to ask one business a question of your own, or when the job needs a longer explanation than the form allows.",
    },
    { h2: "What a business can do about Google's calls" },
    {
      p: "If you own a business and get one of these calls, it is probably real. [Google's page for business owners](https://support.google.com/business/answer/7690269?hl=en) says the calls are monitored and recorded, that customers and businesses use the feature at no charge, and that Google never asks for payment or card details. You can opt out.",
    },
    { h2: "When Google's calls are not enough" },
    {
      ul: [
        "You live outside the four countries, or the business is in Canada. Use a service that calls the number you type and lists your country.",
        "The business is not verified by Google, which is common for small places and people who work alone.",
        "The call has to mention your health, such as asking a clinic about an appointment.",
        "You want the call made in your own voice. Google's pages describe an assistant from Google and offer no copy of yours.",
        "You are waiting for a person to be free. Phones have a separate feature for that: they hold your place and ring you when somebody answers.",
      ],
    },
    {
      p: "For the other services, see [our comparison of the assistants](/blog/ai-that-makes-phone-calls-for-you) or [the alternatives to Google Duplex](/blog/google-duplex-alternative), the technology behind these calls. We make one of them, and both articles say so.",
    },
    { h2: "Or let Bluebox make the call" },
    {
      p: "With Bluebox you type the number and the question on the website, for example what a plumber charges to replace a kitchen faucet. It calls that business, asks, and tells you what they said. It sounds like you, in a copy of your own voice that you agreed to, or in a ready-made one. Every call opens by saying it is an AI assistant calling on your behalf and that the call is recorded.",
    },
    {
      p: "It calls ordinary US and Canada numbers in English, one call at a time, so three quotes are three calls that you start. It does not wait on hold or work through a phone menu, which the Pixel feature does. [Our front page](/#pricing) has the prices and says whether the service is open.",
    },
  ],
  faq: [
    {
      q: "Do I need a Pixel phone for Google to make calls for me?",
      a: "No. The Gemini app and the Gemini website can call US businesses without one. Only the version that calls from your own number needs a Pixel 10 or 11.",
    },
    {
      q: "Can Gemini make dinner reservations?",
      a: "Yes. Google lists booking and managing reservations among the things Gemini can call about, for US restaurants that Google has verified and outside a few states.",
    },
    {
      q: "Does it cost anything?",
      a: "Google's help page for the Gemini app names no charge and says carrier fees do not apply. The Pixel version needs a paid Google AI subscription and uses your own carrier plan.",
    },
    {
      q: "Can Gemini call my doctor?",
      a: "It can book appointments, but Google says it cannot make calls that share health information. A clinic that asks why you are coming in may be the end of the call.",
    },
  ],
  sources: [
    { name: "Google: Ask Gemini to make phone calls to businesses", url: "https://support.google.com/gemini/answer/18961634?hl=en" },
    { name: "Google: Ask Gemini to handle your everyday phone calls on your Pixel phone", url: "https://support.google.com/gemini/answer/18336420?hl=en" },
    {
      name: "TechCrunch: Google tests letting Gemini call businesses for you (September 24, 2026)",
      url: "https://techcrunch.com/2026/09/24/google-tests-letting-gemini-make-phone-calls-initially-for-us-pixel-owners/",
    },
    { name: "Google: How to check pricing for local businesses with AI in Google Search", url: "https://support.google.com/websearch/answer/16421135?hl=en" },
    { name: "Google: About automated calls and texts from Google to your business", url: "https://support.google.com/business/answer/7690269?hl=en" },
  ],
};
