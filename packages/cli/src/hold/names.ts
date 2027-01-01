// spec/call/hold.md, "Story: Wait on hold and get through a menu"
const NAMES_A_BRAIN_MAKES_UP: ReadonlySet<string> = new Set(
  [
    "aaron adam alan alex alexander alice amanda amy andrea andrew angela ann anna anne anthony ashley barbara benjamin betty brandon brenda brian caroline carlos carol catherine charles charlotte chris christina christine christopher",
    "cynthia daniel david deborah debra dennis diane donald donna dorothy edward elizabeth ellen emily emma eric ethan eva evelyn gary george gregory hannah harry heather helen henry isabella jacob james jane janet jason jean jeffrey jennifer jeremy",
    "jerry jessica joan joe john jonathan jose joseph joshua juan judith julia julie justin karen katherine kathleen kelly kenneth kevin kimberly larry laura lauren linda lisa lucas lucy luis margaret maria marie martha mary matthew megan melissa",
    "michael michelle mike nancy nathan nicholas nicole noah olivia pamela patricia patrick paul peter rachel raymond rebecca richard robert roger ronald ruth ryan samantha samuel sandra sara sarah scott sean sharon sophia sophie stephanie stephen",
    "steven susan teresa theresa thomas timothy tyler victoria vincent virginia walter william zachary",
    "abby beth bob bobby cathy chloe dan danny dave debbie ella fred greg jake jenny jim jimmy kate katie kim leo liam liz mia nick noel oscar phil ron sally sam steve ted tim tom tony zoe",
    "adams allen anderson campbell clark collins davis doe edwards evans garcia gonzalez harris hernandez jackson johnson jones lee lewis lopez martin martinez miller mitchell moore morris murphy nelson nguyen perez phillips",
    "ramirez roberts robinson rodriguez sanchez smith stewart thompson torres turner williams wilson",
  ].flatMap((names) => names.split(" ")),
);

const wordsOf = (text: string): readonly string[] => text.toLowerCase().match(/\p{L}+/gu) ?? [];

export function saysANameNobodyWrote(words: string, errand: string, said: string): boolean {
  const known = new Set([...wordsOf(errand), ...wordsOf(said)]);
  return wordsOf(words).some((word) => NAMES_A_BRAIN_MAKES_UP.has(word) && !known.has(word));
}
