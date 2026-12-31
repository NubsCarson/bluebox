import type { Post } from "../types.ts";

export const post: Post = {
  slug: "how-deaf-people-make-phone-calls",
  market: "deaf-hard-of-hearing",
  keyword: "how do deaf people make phone calls",
  title: "How do deaf people make phone calls? Relay, captions and RTT",
  description:
    "How deaf and hard of hearing people make phone calls in the US: 711 relay, video relay, captioned phones and real-time text, and what businesses must do.",
  date: "2026-12-30",
  summary:
    "In the US, deaf and hard of hearing people make phone calls through free relay services, where an operator or sign language interpreter passes the conversation between text or sign and voice, or with captioned phones and real-time text. Which one fits depends on whether you sign, speak or type, and other countries run their own services.",
  body: [
    { h2: "How do deaf people make phone calls?" },
    {
      p: "Often they do not need to. Text, email, chat and video calls in sign language cover a lot of daily life. But plenty of doctors, landlords, banks and small businesses still only pick up a voice line. For those calls there are several tools in the United States, and most are free to the user.",
    },
    {
      ul: [
        "If you type: text relay through 711, IP Relay, or real-time text.",
        "If you sign: video relay service.",
        "If you speak but cannot hear well on the phone: a captioned phone.",
        "If you hear but your speech is hard to understand: speech-to-speech relay.",
      ],
    },
    { h2: "Text relay and 711" },
    {
      p: "The Telecommunications Relay Service (TRS) is the oldest option. You dial 711 and reach a communications assistant. You type, the assistant reads your words aloud to the other person, then types what they say back to you. The [US Department of Justice's ADA guidance](https://www.ada.gov/resources/effective-communication/) describes it as a free nationwide service reached by calling 7-1-1.",
    },
    {
      p: "Relay was built for TTY machines, the text telephones many deaf people once had at home. The [National Institute on Deafness and Other Communication Disorders](https://www.nidcd.nih.gov/health/assistive-devices-people-hearing-voice-speech-or-language-disorders) (NIDCD) says TTYs have almost become a thing of the past, and that people can now place relay calls using almost any device with a keypad. The [National Association of the Deaf](https://www.nad.org/resources/technology/telephone-and-relay-services/) (NAD) notes that relay services are free to relay users and run around the clock.",
    },
    { h2: "Video relay service (VRS)" },
    {
      p: "If American Sign Language is your language, typing English can be slow and stiff. Video relay fixes that. The ADA guidance describes VRS as a free, subscriber-based service for people who use sign language and have a videophone, smartphone or computer with video. You sign to an interpreter on screen. The interpreter speaks to the hearing person and signs their reply back to you.",
    },
    {
      p: "[A 2022 Congressional Research Service report](https://www.everycrsreport.com/files/2022-07-29_R42830_c527ba4cbd1852381e9f9590b3ffaf7dbd9adb84.html) explains how it is paid for. The Federal Communications Commission (FCC) regulates VRS, the service is free to the caller, and providers are reimbursed from the TRS Fund, which is financed by providers of interstate telecommunications services. VRS providers must give each user a 10-digit phone number, which also lets users make 911 calls. VRS is not the same as video remote interpreting, a fee-based service for in-person conversations.",
    },
    { h2: "IP Relay and real-time text (RTT)" },
    {
      p: "IP Relay is text relay over the internet. NAD describes it as internet-based communication through text relay services. You type in an app or web page instead of on a TTY, and an operator voices the call.",
    },
    {
      p: "Real-time text is different. It is built into the phone, and each character is sent as you type, so the other person reads along instead of waiting for you to hit send. [Apple's iPhone guide](https://support.apple.com/guide/iphone/iph3e2e47fe/ios) says software RTT needs no additional devices and lets you set a relay number for relay calls. It also says RTT is not supported by all carriers or in all countries or regions, so check with your carrier.",
    },
    { h2: "Captioned phones for people who speak" },
    {
      p: "Many hard of hearing and late-deafened people speak for themselves and only need help with the listening half. NIDCD says captioned telephones let you carry on a spoken conversation while a transcript of the other person's words appears on a screen.",
    },
    {
      p: "The internet version is called IP Captioned Telephone Service, or IP CTS. [Guidance from the American Speech-Language-Hearing Association](https://www.asha.org/aud/Captioned-Phone-Services/) (ASHA) and the American Academy of Audiology says it works with a phone and an internet-connected device or as a smartphone app, and that it is free to people with hearing loss. It is funded through the TRS Fund, which the FCC administers. The same guidance says the FCC prohibits its use by people who do not have a hearing loss, so providers ask you to confirm that you need it.",
    },
    { h2: "Speech-to-speech relay for speech differences" },
    {
      p: "Relay is not only for deaf callers. The ADA guidance notes that TRS also serves callers who have speech disabilities. With speech-to-speech relay, you talk in your own voice or with a speech device, and a trained operator repeats your words to the other person when needed.",
    },
    {
      p: "[Maryland's state relay program](https://mdod.maryland.gov/tam/Pages/sts.aspx), for example, says its service is free and open to anyone who can hear clearly but has trouble being understood, and it names stuttering, stroke, Parkinson's and cerebral palsy. You dial 711, ask for a speech-to-speech call, and tell the operator how much help you want. State relay programs can differ in the details, so check yours.",
    },
    { h2: "What businesses must do, and what to say" },
    {
      p: "Staff who have never had a relay call may be unsure what to do with one. In the US, hanging up is not an option for most organizations. The Department of Justice's ADA guidance, last updated in 2020, says covered entities, which include state and local governments and businesses that serve the public, are required to accept calls placed through TRS and VRS, and staff must treat relay calls just like other calls. This is general information, not legal advice.",
    },
    {
      ul: [
        "To open a relay call: Hello, I am calling through a relay service. Please stay on the line.",
        "If they seem unsure: I am deaf and an operator is voicing my words. There may be short pauses.",
        "To get it in writing: Can you confirm that by email or text?",
        "If you answer phones at a business: Thanks for holding. Go ahead, I am listening.",
      ],
    },
    {
      p: "Everything above describes the United States. Other countries run their own services with their own rules. In the UK, for example, [Relay UK](https://www.relayuk.bt.com/) lets you type in an app while a relay assistant speaks your words, and the service itself is free, with normal call charges. Look up the national relay service where you live.",
    },
    { h2: "Where an AI caller like Bluebox fits" },
    {
      p: "Bluebox is not a relay service, not an FCC program, and it does not give you live captions. It works differently. You type what you need, such as asking the pharmacy if your prescription is in stock. Bluebox places the call, speaks and listens, and afterward tells you in text what was said. Every call opens by saying it is an AI assistant calling on your behalf. You can use a ready-made voice or a clone of your own.",
    },
    {
      p: "That suits short errands with a clear goal. For a real back-and-forth conversation, relay or a captioned phone is the right tool, because you take part live. Bluebox works in English only, makes one call at a time, and does not call emergency services. The first 15 minutes are free.",
    },
  ],
  faq: [
    {
      q: "Is relay service free?",
      a: "In the US, yes for the user. The Department of Justice describes 711 relay as a free nationwide service and video relay as a free, subscriber-based service. Other countries have their own arrangements.",
    },
    {
      q: "What happens when I dial 711?",
      a: "You reach a communications assistant who places your call. They read what you type to the other person and type back what that person says.",
    },
    {
      q: "Can a business refuse a relay call?",
      a: "US Department of Justice ADA guidance says covered entities must accept calls placed through TRS and VRS and treat them like other calls. Rules differ outside the US.",
    },
    {
      q: "How do people who stutter make phone calls?",
      a: "Many simply call and ask for patience. In the US, speech-to-speech relay is another option: dial 711 and ask for it, and a trained operator repeats your words when needed.",
    },
    {
      q: "Does Bluebox caption my calls?",
      a: "No. Bluebox makes the call for you and tells you afterward in text what was said. For live captions, use a captioned phone service.",
    },
  ],
  sources: [
    {
      name: "ADA.gov, US Department of Justice: ADA Requirements: Effective Communication",
      url: "https://www.ada.gov/resources/effective-communication/",
    },
    {
      name: "NIDCD: Assistive Devices for People with Hearing, Voice, Speech, or Language Disorders",
      url: "https://www.nidcd.nih.gov/health/assistive-devices-people-hearing-voice-speech-or-language-disorders",
    },
    {
      name: "National Association of the Deaf: Telephone and Relay Services",
      url: "https://www.nad.org/resources/technology/telephone-and-relay-services/",
    },
    {
      name: "Congressional Research Service: Video Relay Service: Program Funding and Reform (2022)",
      url: "https://www.everycrsreport.com/files/2022-07-29_R42830_c527ba4cbd1852381e9f9590b3ffaf7dbd9adb84.html",
    },
    {
      name: "Apple Support: Set up and use RTT and TTY on iPhone",
      url: "https://support.apple.com/guide/iphone/iph3e2e47fe/ios",
    },
    {
      name: "ASHA: Suggested Best Practices for Audiologists' Determination of Need for Captioned Phone Services",
      url: "https://www.asha.org/aud/Captioned-Phone-Services/",
    },
    {
      name: "Maryland Department of Disabilities: Maryland Relay Speech-to-Speech",
      url: "https://mdod.maryland.gov/tam/Pages/sts.aspx",
    },
    {
      name: "Relay UK: Helping people with hearing and speech difficulties communicate over the phone",
      url: "https://www.relayuk.bt.com/",
    },
  ],
};
