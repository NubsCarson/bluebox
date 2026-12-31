import type { Post } from "../types.ts";

export const post: Post = {
  slug: "how-ai-voice-cloning-works",
  market: "clone-your-voice",
  keyword: "how does ai voice cloning work",
  title: "How Does AI Voice Cloning Work? A Plain-English Guide",
  description:
    "How AI voice cloning works in plain words, how much audio it needs, how to record a good sample, what the law says, and how to guard against scams.",
  date: "2026-12-30",
  summary:
    "AI voice cloning works by turning a short recording of a voice into a compact numerical description of how that voice sounds, then using it to steer a speech model trained on many other voices. Because the model already knows how to speak, published systems need only seconds to minutes of audio, which is why consent and disclosure matter.",
  body: [
    { h2: "How does AI voice cloning work" },
    {
      p: "A voice cloning system has two parts. The first is a speech model that has learned from a very large number of recorded voices how spoken language sounds: how letters become sounds, where people pause, how pitch rises in a question. The second is a short recording of the voice you want. The system measures what makes that voice distinct and asks the speech model to say new words with those traits.",
    },
    {
      p: "This is why modern cloning is fast. Older text-to-speech voices were built by recording one person for many hours and training a model on that person alone. Today the heavy training is done once, on many speakers, before your voice is ever involved.",
    },
    { h2: "What are speaker embeddings and zero-shot text to speech" },
    {
      p: "A speaker embedding is a list of numbers that summarizes a voice. [A 2018 research paper published at NeurIPS](https://arxiv.org/abs/1806.04558), Transfer Learning from Speaker Verification to Multispeaker Text-To-Speech Synthesis, describes the approach many systems still follow. A speaker encoder network, first trained to tell speakers apart, produces a fixed-size embedding from seconds of reference speech. A synthesizer then generates speech from text, guided by that embedding. The authors reported natural speech for speakers the system had never seen in training.",
    },
    {
      p: "Zero-shot means exactly that: the model is not retrained on your voice. It works from the reference clip alone. [The 2023 VALL-E paper](https://arxiv.org/abs/2301.02111) took a different route to the same goal. It treats audio as a sequence of tokens from a neural audio codec and trains a language model on them, much as a text model predicts the next word. Given your clip as a prompt, it continues in the same voice with new words.",
    },
    { h2: "How much audio do you need to clone a voice" },
    {
      p: "Less than most people expect, and the number depends on the system.",
    },
    {
      ul: [
        "Research: the VALL-E paper reports synthesizing speech with only a 3-second enrolled recording of an unseen speaker, after training on 60,000 hours of English speech.",
        "Commercial instant cloning: [ElevenLabs documentation recommends](https://elevenlabs.io/docs/product-guides/voices/voice-cloning/instant-voice-cloning) approximately 1 to 2 minutes of clear audio and says recording more than 3 minutes yields little improvement.",
        "Commercial fine-tuned cloning: the same documentation lists 30 to 180 minutes of good audio for its professional option, which trains on the voice itself.",
      ],
    },
    {
      p: "A few seconds can capture the general sound of a voice. More audio, up to a point, helps a system hold your pacing and accent across longer speech. Each product sets its own requirement, so follow the instructions of the one you use.",
    },
    { h2: "How to record a good voice sample" },
    {
      p: "The model copies everything in the recording, not only your voice. ElevenLabs documentation notes that pace, accent, breathing and background noise are all picked up. A clean, steady sample matters more than a long one.",
    },
    {
      ol: [
        "Pick a quiet, soft room. Carpet, curtains and a closet full of clothes cut echo. Turn off fans and close windows.",
        "Keep the microphone a steady hand's width from your mouth and slightly to one side.",
        "Speak the way you want the clone to speak. If it will make phone calls, talk as you do on the phone, not as you read aloud.",
        "Keep your volume and energy even. Wide swings in pitch and loudness make results less predictable.",
        "Read natural sentences with a mix of statements and questions. If you stumble, start the sentence again.",
        "Listen back with headphones. If you hear hum, echo or another voice, record again.",
      ],
    },
    { h2: "Is voice cloning legal" },
    {
      p: "Cloning your own voice is generally yours to do. The legal risk is in cloning someone else or deceiving people. This is general US information as of December 2026, not legal advice, and rules vary by state and country.",
    },
    {
      ul: [
        "FCC: in [a declaratory ruling released February 8, 2024](https://docs.fcc.gov/public/attachments/FCC-24-17A1.pdf), the Federal Communications Commission confirmed that AI-generated voices are artificial voices under the Telephone Consumer Protection Act. Calls using them need the prior express consent of the person called unless an emergency or exemption applies, and must identify who is responsible for the call.",
        "FTC: on February 15, 2024, [the Federal Trade Commission finalized a rule](https://www.ftc.gov/news-events/news/press-releases/2024/02/ftc-proposes-new-protections-combat-ai-impersonation-individuals) against impersonating governments and businesses and proposed extending it to impersonation of individuals, citing voice cloning scams. In [a notice published on October 1, 2026](https://www.federalregister.gov/d/2026-20143), the FTC said it had held a hearing on that proposal in January 2025 and was still evaluating its options.",
        "Tennessee: the ELVIS Act took effect July 1, 2024. According to [a Holland & Knight summary](https://www.hklaw.com/en/insights/publications/2024/04/first-of-its-kind-ai-law-addresses-deep-fakes-and-voice-clones), it protects a person's voice as a property right, covers both the actual voice and a simulation of it, and can reach tools whose primary purpose is producing a specific person's voice without authorization.",
        "Congress: the NO FAKES Act would create federal liability for distributing unauthorized digital replicas of a person's voice or likeness. [A sponsor's release says](https://www.blackburn.senate.gov/2026/6/blackburn-coons-bipartisan-bill-to-protect-individuals-and-creators-from-deepfakes-passes-senate-judiciary-committee) it advanced unanimously out of the Senate Judiciary Committee on June 18, 2026. When we checked on December 31, 2026, we found no record of a vote by the full Senate or of it becoming law.",
      ],
    },
    { h2: "How to protect your family from voice clone scams" },
    {
      p: "The same technology powers a common fraud. In [a March 2023 consumer alert](https://consumer.ftc.gov/consumer-alerts/2023/03/scammers-use-ai-enhance-their-family-emergency-schemes), the FTC warned that a scammer needs only a short audio clip of a relative, which could come from content posted online, and a voice cloning program to fake a family emergency call. Its advice is blunt: do not trust the voice.",
    },
    {
      ul: [
        "Hang up and call the person back on a number you already know is theirs.",
        "If you cannot reach them, try another relative or a friend who may know where they are.",
        "Treat requests for wire transfers, cryptocurrency or gift card numbers as a warning sign. The FTC says scammers choose payments that are hard to get back.",
        "Agree on a family code word now, so anyone can ask for it on a call that feels wrong. This is a common precaution, not part of the FTC alert.",
        "Report scam calls at ReportFraud.ftc.gov.",
      ],
    },
    {
      p: "If a caller pressures you, a short script helps: \"I'm going to hang up and call you back on your usual number.\" A real relative will understand.",
    },
    { h2: "How to use a voice clone responsibly" },
    {
      ul: [
        "Clone only your own voice. Do not clone a relative, a coworker or a public figure, even as a joke.",
        "Tell people. A cloned voice should say that it is one, at the start of a call or message.",
        "Read how the service stores your recording and whether you can delete it.",
        "Do not share your voice model, and remove it from services you stop using.",
      ],
    },
    { h2: "Or let Bluebox make the call" },
    {
      p: "Bluebox applies these rules to one job: phone calls. You clone your own voice from a short recording, confirm your consent, and type what you need, such as asking a pharmacy whether a prescription is in stock. Bluebox places the call, does the talking, and tells you what was said. Every call opens by saying it is an AI assistant calling on your behalf. You can pick a ready-made voice instead, and the first 15 minutes of calling are free.",
    },
  ],
  faq: [
    {
      q: "How much audio does AI need to clone a voice?",
      a: "It depends on the system. The 2023 VALL-E research paper reported cloning from a 3-second recording. ElevenLabs documentation recommends about 1 to 2 minutes of clear audio for instant cloning and 30 to 180 minutes for its professional option.",
    },
    {
      q: "What is zero-shot voice cloning?",
      a: "Zero-shot cloning means the speech model is not retrained on the new voice. It uses a short reference clip to capture how the speaker sounds and generates new speech in that voice right away.",
    },
    {
      q: "Is it legal to clone someone else's voice?",
      a: "Often not without their permission. Tennessee's ELVIS Act protects a person's voice, including simulations of it, and federal rules restrict AI-voice calls made without consent. Laws vary by state and country, so get permission in writing and seek legal advice for commercial use.",
    },
    {
      q: "Can scammers clone my voice from social media?",
      a: "The FTC warned in 2023 that a scammer needs only a short audio clip, which could come from content posted online. If a relative calls in distress asking for money, hang up and call them back on a number you know.",
    },
  ],
  sources: [
    {
      name: "arXiv: Transfer Learning from Speaker Verification to Multispeaker Text-To-Speech Synthesis (Jia et al., 2018)",
      url: "https://arxiv.org/abs/1806.04558",
    },
    {
      name: "arXiv: Neural Codec Language Models are Zero-Shot Text to Speech Synthesizers (Wang et al., 2023)",
      url: "https://arxiv.org/abs/2301.02111",
    },
    {
      name: "ElevenLabs Documentation: Instant Voice Cloning",
      url: "https://elevenlabs.io/docs/product-guides/voices/voice-cloning/instant-voice-cloning",
    },
    {
      name: "Federal Communications Commission: Declaratory Ruling FCC 24-17, Implications of Artificial Intelligence Technologies on Protecting Consumers from Unwanted Robocalls and Robotexts",
      url: "https://docs.fcc.gov/public/attachments/FCC-24-17A1.pdf",
    },
    {
      name: "Federal Trade Commission: FTC Proposes New Protections to Combat AI Impersonation of Individuals",
      url: "https://www.ftc.gov/news-events/news/press-releases/2024/02/ftc-proposes-new-protections-combat-ai-impersonation-individuals",
    },
    {
      name: "Federal Trade Commission: Rule on Impersonation of Government and Businesses, advance notice of proposed rulemaking (October 1, 2026)",
      url: "https://www.federalregister.gov/d/2026-20143",
    },
    {
      name: "Federal Trade Commission: Scammers use AI to enhance their family emergency schemes",
      url: "https://consumer.ftc.gov/consumer-alerts/2023/03/scammers-use-ai-enhance-their-family-emergency-schemes",
    },
    {
      name: "Holland & Knight: First-of-Its-Kind AI Law Addresses Deep Fakes and Voice Clones",
      url: "https://www.hklaw.com/en/insights/publications/2024/04/first-of-its-kind-ai-law-addresses-deep-fakes-and-voice-clones",
    },
    {
      name: "Office of Senator Marsha Blackburn: Blackburn, Coons Bipartisan Bill to Protect Individuals and Creators from Deepfakes Passes Senate Judiciary Committee",
      url: "https://www.blackburn.senate.gov/2026/6/blackburn-coons-bipartisan-bill-to-protect-individuals-and-creators-from-deepfakes-passes-senate-judiciary-committee",
    },
  ],
};
