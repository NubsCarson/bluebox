import type { Market } from "../types.ts";

export const market: Market = {
  slug: "caregivers",
  name: "Family caregivers",
  keywords: [
    "calling doctors for an aging parent",
    "help managing phone calls for elderly mother",
    "calling my parent's pharmacy for them",
    "phone calls for family caregivers",
  ],
  title: "Help Making Phone Calls for Elderly Parents | Bluebox",
  description:
    "Bluebox calls your parent's doctor, pharmacist or building manager for you and tells you what was said. Your first 15 minutes of calling are free.",
  headline: "Care for your parent without making every call",
  sub:
    "Bluebox calls the doctor's office, neighborhood pharmacy or building manager you choose, does the talking, and tells you what was said.",
  asks: [
    "Call Mom's cardiologist and confirm her appointment on the 14th at 10 am.",
    "Call Dad's neighborhood pharmacy and ask if his refill is ready for pickup.",
    "Call Dad's building manager and ask when the elevator will be fixed.",
  ],
  points: [
    {
      title: "Hand off the call",
      body: "Type who to call and what to ask. Bluebox places the call and does the talking.",
    },
    {
      title: "It sounds like you",
      body: "Record a short sample once. Bluebox makes your calls in your own voice.",
    },
    {
      title: "You get the answer",
      body: "After each call, Bluebox tells you what was said, so you can pass it on.",
    },
  ],
  faq: [
    {
      q: "Will it sound like me?",
      a: "Yes. Record a short sample once and Bluebox makes your calls in your voice. You can pick a ready-made voice instead.",
    },
    {
      q: "Which calls for a parent work best?",
      a: "Confirming an appointment, checking hours, asking if a refill is ready, or asking what forms an office needs.",
    },
    {
      q: "Can it call Medicare, an insurer or a utility?",
      a: "Those lines usually answer with a menu, a wait and an identity check, and Bluebox does none of the three. The guide below explains how to get permission on file and call yourself.",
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
  post: "making-phone-calls-for-an-aging-parent",
};
