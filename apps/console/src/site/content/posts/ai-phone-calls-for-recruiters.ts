import type { Post } from "../types.ts";

export const post: Post = {
  slug: "ai-phone-calls-for-recruiters",
  market: "recruiters",
  keyword: "ai for recruiter phone calls",
  title: "AI for recruiter phone calls: what to hand off and what to keep",
  description:
    "Which recruiting calls an AI can make, which need a human, and the hiring, consent and recording laws to know before an AI voice phones a candidate.",
  date: "2026-12-30",
  summary:
    "AI can take the logistics calls in recruiting: scheduling interviews, confirming start dates, booking reference checks and reminding candidates. Keep screening and any decision about a candidate with a human, because laws in New York City, Illinois and the EU regulate AI that evaluates people for jobs.",
  body: [
    { h2: "Which recruiter phone calls can AI handle?" },
    {
      p: "Sort your call list into two piles. Logistics calls move a date, a time or a document from one person to another. Judgment calls form or deliver an opinion about a person. An AI voice is a reasonable fit for the first pile and a poor fit for the second.",
    },
    {
      ul: [
        "Logistics: offering interview slots and confirming one, rescheduling, reminding a candidate the day before, confirming a start date and what to bring, asking a referee when they can take a 15 minute call, checking with an office that a background check form arrived.",
        "Judgment: phone screens, salary conversations, reference checks themselves, rejections, offers, and any call where the candidate is likely to ask why.",
      ],
    },
    {
      p: "A useful test: if the notes from the call could change whether someone gets the job, a person should make it.",
    },
    { h2: "How should you tell candidates an AI is calling?" },
    {
      p: "Plainly, and first. A candidate who works out halfway through a call that the voice is not a person will wonder what else your company automates. Open with it: Hi, this is an AI assistant calling on behalf of Jordan Lee at Harbor Staffing about your interview for the warehouse lead role. I only handle scheduling. Jordan can meet Tuesday at 10 or Wednesday at 2. Which works for you?",
    },
    {
      p: "Give a way out in the same breath. If you would rather talk to Jordan directly, I will let them know and they will call you. Then honor it. For reminders, keep it short: Your interview is tomorrow at 10 a.m. at 40 Dock Street. Ask for Jordan at the front desk. Can you still make it?",
    },
    {
      p: "Ask for permission before the first call, not during it. A line on the application form does the job: I agree that [company] may call me at this number about my application, including with an AI voice. In February 2024 [the FCC announced a ruling](https://docs.fcc.gov/public/attachments/DOC-400393A1.pdf) that AI-generated voices count as artificial voices under the Telephone Consumer Protection Act, a law that requires prior consent for artificial voice calls to cell phones.",
    },
    { h2: "What laws cover AI in hiring?" },
    {
      p: "These laws are aimed at AI that evaluates people. They are the reason to keep an AI caller on logistics. Facts below are as of December 2026. Rules vary by place and change often, and this is general information, not legal advice.",
    },
    {
      ul: [
        "[New York City Local Law 144 of 2021](https://www.nyc.gov/site/dca/about/automated-employment-decision-tools.page): employers and employment agencies may not use an automated employment decision tool unless it has had a bias audit within one year of use, information about the audit is public, and candidates have been given notice. The city's Department of Consumer and Worker Protection began enforcement on July 5, 2023, and says notice must come 10 business days before the tool is used.",
        "Illinois Artificial Intelligence Video Interview Act, in effect since January 1, 2020: [as SHRM summarizes it](https://www.shrm.org/mena/topics-tools/employment-law-compliance/illinois-employers-must-comply-artificial-intelligence-video-interview-act), an employer that uses AI to analyze recorded video interviews must tell applicants, explain how the AI works and what it assesses, get consent before the interview, limit who sees the video, and destroy it within 30 days of a request.",
        "Illinois HB 3773, effective January 1, 2026: [according to law firm Crowell and Moring](https://www.crowell.com/en/insights/client-alerts/artificial-intelligence-in-employment-update-illinois-requires-notice-and-prohibits-discriminatory-impact-in-use-of-ai), it amends the Illinois Human Rights Act to bar using AI in recruitment, hiring, promotion, discipline, discharge and similar decisions where it has a discriminatory effect, requires notice to employees when AI is used for those purposes, and bars using zip codes as a proxy for protected classes.",
        "EU AI Act: [Annex III lists as high-risk](https://artificialintelligenceact.eu/annex/3/) AI systems intended for recruitment or selection, in particular to place targeted job advertisements, to analyze and filter applications, and to evaluate candidates. [The Future of Privacy Forum reports](https://fpf.org/blog/the-ai-act-implementation-timeline-what-changes-under-the-ai-omnibus) that after the AI Omnibus, published in the EU's Official Journal on July 24, 2026, the high-risk requirements for Annex III systems apply from December 2, 2027 rather than August 2, 2026.",
      ],
    },
    { h2: "Why should AI calls stay on logistics, not screening?" },
    {
      p: "Look at what those laws have in common. Each one switches on when software analyzes, filters or evaluates a person. A call that offers two interview times and writes down the answer does none of that. A call that asks screening questions and summarizes how the candidate did starts to look like evaluation, and brings audits, notices and discrimination risk with it.",
    },
    {
      p: "There is a human reason too. Candidates remember how a company treated them. Being scheduled by an honest AI assistant is a small thing. Being judged by one, without being told, is not. So do not ask an AI caller to rate tone or enthusiasm, and do not let what it reports back feed a hiring decision beyond the facts: the time agreed, the date confirmed, the document received.",
    },
    { h2: "Do you need consent to record a call with a candidate?" },
    {
      p: "It depends on the state, and this applies whether a person or an AI makes the call. [Federal law allows recording](https://www.law.cornell.edu/uscode/text/18/2511) when one party to the call consents. The [Reporters Committee for Freedom of the Press recording guide](https://reporterscommittee.org/introduction-to-reporters-recording-guide) says about 11 states primarily require the consent of everyone on the call: California, Delaware, Florida, Illinois, Maryland, Massachusetts, Michigan (at least for recordings by third parties), Montana, New Hampshire, Pennsylvania and Washington. A few others, including Connecticut and Nevada, require all-party consent for phone calls in particular.",
    },
    {
      p: "When the two ends of a call are in different states, the guide's advice to journalists is to assume the stricter law applies. For a recruiter the safe habit is the same everywhere: say at the start that the call is being recorded, and ask if that is all right. If the answer is no, stop recording or end the call.",
    },
    { h2: "Free and low-cost options that are not AI" },
    {
      ul: [
        "A scheduling link in your email signature and outreach, so candidates pick a slot without any call.",
        "Calendar invites with the address, the interviewer's name and a reminder set for the day before.",
        "A text or email reminder template, sent with the candidate's permission.",
        "A daily 30 minute calling block, done in one sitting with the list in front of you.",
        "A coordinator or shared assistant who owns scheduling for the whole team.",
      ],
    },
    {
      p: "These cover most scheduling. The phone still wins when someone has not answered two emails, when the start date is tomorrow, or when the person on the other end is a referee or an office that only picks up calls.",
    },
    { h2: "Or let Bluebox make the call" },
    {
      p: "Bluebox makes one phone call at a time to a number you choose. You type what you need, such as call Sam Ortiz and confirm Monday's 9 a.m. start at the Dock Street site, and it places the call, does the talking and tells you what was said. It speaks in your own cloned voice or a ready-made one, in English, and opens every call by saying it is an AI assistant calling on your behalf.",
    },
    {
      p: "It is not an autodialer and it should not screen or assess candidates. Getting the consent the law requires is your responsibility. The first 15 minutes are free.",
    },
  ],
  faq: [
    {
      q: "Can AI make recruiting calls for me?",
      a: "Yes for logistics such as scheduling interviews, reminders and confirming start dates, provided the candidate agreed to AI voice calls and the call says it is an AI. Keep screening, references, offers and rejections with a person.",
    },
    {
      q: "Is it legal to use AI to screen candidates by phone?",
      a: "It can be, but it is regulated. New York City requires a bias audit and candidate notice for automated employment decision tools, Illinois bars AI use in hiring that has a discriminatory effect, and the EU classes recruitment AI as high-risk.",
    },
    {
      q: "Do I have to tell a candidate the caller is an AI?",
      a: "Do it regardless of what your state requires. It protects the candidate's trust, and prior consent to artificial voice calls is what the US Telephone Consumer Protection Act asks for when you call a cell phone.",
    },
    {
      q: "Which states require everyone's consent to record a call?",
      a: "The Reporters Committee for Freedom of the Press lists about 11: California, Delaware, Florida, Illinois, Maryland, Massachusetts, Michigan, Montana, New Hampshire, Pennsylvania and Washington, with a few more that apply it to phone calls. Federal law requires one party's consent.",
    },
  ],
  sources: [
    {
      name: "NYC Department of Consumer and Worker Protection: Automated Employment Decision Tools (AEDT)",
      url: "https://www.nyc.gov/site/dca/about/automated-employment-decision-tools.page",
    },
    {
      name: "SHRM: Illinois Employers Must Comply with Artificial Intelligence Video Interview Act",
      url: "https://www.shrm.org/mena/topics-tools/employment-law-compliance/illinois-employers-must-comply-artificial-intelligence-video-interview-act",
    },
    {
      name: "Crowell and Moring: Artificial Intelligence in Employment Update: Illinois Requires Notice and Prohibits Discriminatory Impact in Use of AI",
      url: "https://www.crowell.com/en/insights/client-alerts/artificial-intelligence-in-employment-update-illinois-requires-notice-and-prohibits-discriminatory-impact-in-use-of-ai",
    },
    {
      name: "EU Artificial Intelligence Act (Future of Life Institute): Annex III, High-Risk AI Systems",
      url: "https://artificialintelligenceact.eu/annex/3/",
    },
    {
      name: "Future of Privacy Forum: The AI Act Implementation Timeline: What Changes Under the AI Omnibus? (July 28, 2026)",
      url: "https://fpf.org/blog/the-ai-act-implementation-timeline-what-changes-under-the-ai-omnibus",
    },
    {
      name: "Reporters Committee for Freedom of the Press: Introduction to the Reporter's Recording Guide",
      url: "https://reporterscommittee.org/introduction-to-reporters-recording-guide",
    },
    {
      name: "Cornell Law School Legal Information Institute: 18 U.S. Code 2511, Interception and disclosure of wire, oral, or electronic communications prohibited",
      url: "https://www.law.cornell.edu/uscode/text/18/2511",
    },
    {
      name: "Federal Communications Commission: FCC Makes AI-Generated Voices in Robocalls Illegal (February 8, 2024)",
      url: "https://docs.fcc.gov/public/attachments/DOC-400393A1.pdf",
    },
  ],
};
