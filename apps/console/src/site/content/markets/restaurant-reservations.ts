import type { Market } from "../types.ts";

export const market: Market = {
  slug: "restaurant-reservations",
  name: "Restaurant reservations",
  keyword: "ai to make dinner reservations",
  keywords: [
    "ai to call restaurant for reservation",
    "ai agent to make restaurant reservations",
    "ai that calls restaurants for you",
    "book a restaurant by phone without calling",
    "what is the best app to make dining reservations",
  ],
  title: "AI to Make Dinner Reservations by Phone | Bluebox",
  description:
    "Bluebox calls the restaurant, asks for your table, and tells you what they said. It can sound like you. First 15 minutes free.",
  headline: "Get the table without making the call",
  sub: "Type the restaurant, the time and your party size, and Bluebox calls and reports back.",
  asks: [
    "Call Lucia's and book a table for four this Friday at 7:30, under Dana Reyes.",
    "Ask the bistro if they can seat six on Saturday and have a high chair.",
    "Call and cancel my 8pm reservation tonight under Reyes. Apologize for the short notice.",
  ],
  points: [
    {
      title: "Works where apps do not",
      body: "Some restaurants take bookings only by phone. Bluebox calls the number you give it and asks for your table.",
    },
    {
      title: "Booked under your name",
      body: "The reservation goes under your name, in your own voice.",
    },
    {
      title: "You hear what was said",
      body: "After the call, Bluebox tells you the time, the table and anything the host asked for.",
    },
  ],
  faq: [
    {
      q: "Will it sound like me?",
      a: "Yes. Record a short sample once and Bluebox makes your calls in your voice. You can pick a ready-made voice instead.",
    },
    {
      q: "Can ChatGPT make reservations for me?",
      a: "For some restaurants, online. OpenAI's help page says ChatGPT can show times from OpenTable, Resy or Yelp and complete some of the bookings. It does not change or cancel one.",
    },
    {
      q: "Can Gemini make dinner reservations?",
      a: "Yes. Google's help page says Gemini can call US businesses that Google has verified to book and manage reservations, except in some states. Bluebox calls the number you type, in your own voice if you want.",
    },
    {
      q: "Can it cancel or change a booking?",
      a: "Yes. Tell it the name and time, and what to change.",
    },
    {
      q: "Which numbers can it call?",
      a: "Ordinary numbers in the United States and Canada. Calls are in English and run up to 30 minutes each.",
    },
    {
      q: "What does it cost?",
      a: "Your first 15 minutes of calling are free. After that you pay by the minute.",
    },
  ],
  post: "can-ai-make-restaurant-reservations",
};
