import type { Market } from "../types.ts";

export const market: Market = {
  slug: "appointments",
  name: "Booking appointments",
  keyword: "ai to call and make a doctor appointment for me",
  keywords: [
    "ai to make a doctor appointment",
    "ai to make a dentist appointment",
    "someone to call and make an appointment for me",
    "app that calls to book appointments for you",
    "ai to schedule a vet appointment",
  ],
  title: "AI to Call and Make a Doctor's Appointment for You | Bluebox",
  description:
    "Bluebox phones the doctor, dentist, vet, salon or mechanic for you, books the appointment, and tells you the details. Your first 15 minutes are free.",
  headline: "Get the appointment without making the call",
  sub: "Tell Bluebox who to call and when you are free. It books the visit and tells you the details.",
  asks: [
    "Call Dr. Patel's office and book the earliest new patient visit after 3 pm.",
    "Call Bright Smile Dental and move my Thursday cleaning to any morning next week.",
    "Ask Oak Street Auto if they can do an oil change Saturday and what it costs.",
  ],
  points: [
    {
      title: "Works where portals stop",
      body: "Plenty of offices still book by phone. Bluebox calls the number you give it and asks for a time.",
    },
    {
      title: "It sounds like you",
      body: "Record a short sample once. Bluebox makes your calls in your own voice.",
    },
    {
      title: "You get the details",
      body: "After the call, Bluebox tells you the day, the time and anything the office asked for.",
    },
  ],
  faq: [
    {
      q: "Will it sound like me?",
      a: "Yes. Record a short sample once and Bluebox makes your calls in your voice. You can pick a ready-made voice instead.",
    },
    {
      q: "What kinds of appointments can it book?",
      a: "Any that are booked by a phone call: doctor, dentist, vet, salon, mechanic and similar.",
    },
    {
      q: "What does Bluebox need from me?",
      a: "Who to call, what the visit is for, and the days and times that work. Add what the office will ask for, such as your name, date of birth or insurance.",
    },
    {
      q: "What if the front desk will not talk to an AI?",
      a: "Some will not, most often when they need private details or have to check who you are. Bluebox tells you what they said, and that call is then yours to make.",
    },
    {
      q: "What if the office answers with a phone menu?",
      a: "Bluebox does not work through a phone menu or wait on hold. Give it a number that reaches the front desk.",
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
  post: "how-to-book-a-doctors-appointment-without-calling",
};
