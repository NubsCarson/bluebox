// spec/call/errand.md, "Story: Say who, what and go, and read one answer / A person is looked up in the Contacts of this Mac, and nobody is guessed"
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { nameNumber } from "../src/home-calls.ts";
import { lookInContacts } from "../src/in-contacts.ts";
import { createWishDesk } from "../src/wish.ts";
import { contactsWith, type PretendContact } from "./contacts-rig.ts";
import { inOrder, withWishes } from "./wish-rig.ts";

const numberOf = (at: number) => `+1937555${String(160 + at).padStart(4, "0")}`;
const person = (name: string, at: number, more: Partial<PretendContact> = {}): PretendContact => ({ name, phones: [{ raw: numberOf(at) }], ...more });
const whoIs = async (people: readonly PretendContact[], asked: string) => {
  const answer = await lookInContacts(contactsWith(people), asked, () => true);
  return answer.what === "CallThisPerson" ? answer.name : answer.what === "AskWhichPerson" ? answer.found.map(({ name }) => name) : "nobody";
};

describe("somebody in the Contacts", () => {
  test("is found with accents, apostrophes, dots and hyphens, however the name is typed", async () => {
    const book = ["José Example", "Pat O'Brien", "Dr. Ada Moss", "Anne-Marie Sample", "Zoë D’Angelo", "Dave Example"].map((name, at) => person(name, at));
    const asked = ["José", "Jose", "O'Brien", "O’Brien", "OBrien", "Pat O Brien", "Dr. Moss", "Dr Ada Moss", "Ada Moss", "Anne-Marie", "Anne Marie", "Annemarie", "zoe", "D'Angelo", "Dave"];
    expect(await Promise.all(asked.map((name) => whoIs(book, name)))).toEqual([
      "José Example", "José Example", "Pat O'Brien", "Pat O'Brien", "Pat O'Brien", "Pat O'Brien", "Dr. Ada Moss", "Dr. Ada Moss", "Dr. Ada Moss",
      "Anne-Marie Sample", "Anne-Marie Sample", "Anne-Marie Sample", "Zoë D’Angelo", "Zoë D’Angelo", "Dave Example",
    ]);
    expect(await Promise.all(["Marie-Anne", "Mos", "Brien", "...", "Dave Sample"].map((name) => whoIs(book, name)))).toEqual(Array.from({ length: 5 }, () => "nobody"));
  });

  test("is found behind many others whose names only contain the same letters", async () => {
    const book = [...Array.from({ length: 40 }, (_, at) => person(`Joanne ${String(at)}`, at)), person("Ann Example", 50)];
    expect(await whoIs(book, "Ann")).toBe("Ann Example");
  });

  test("is never called unasked when the name says whose mom, dad or dentist it is", async () => {
    expect(await whoIs([person("Emma's Mom", 1)], "Mom")).toEqual(["Emma's Mom"]);
    expect(await whoIs([person("Mom (Sam's)", 1)], "my mom")).toEqual(["Mom (Sam's)"]);
    expect(await whoIs([person("Dad of Tim", 1)], "Dad")).toEqual(["Dad of Tim"]);
    expect(await whoIs([person("The Millers", 1, { organization: "Grandma of Lea" })], "granny")).toEqual(["The Millers"]);
    expect(await whoIs([person("Emma's dentist", 1)], "the dentist")).toEqual(["Emma's dentist"]);
    expect(await whoIs([person("Mom", 1), person("Emma's Mom", 2)], "Mom")).toEqual(["Mom", "Emma's Mom"]);
    expect(await whoIs([person("Emma's Mom", 1)], "Emma's mom")).toBe("Emma's Mom");
    expect(await whoIs([person("Mother", 1)], "Mom")).toBe("Mother");
    expect(await whoIs([person("My Mom", 1)], "mom")).toBe("My Mom");
    expect(await whoIs([person("Linda Example", 1, { nickname: "Mom" })], "Mom")).toBe("Linda Example");
    expect(await whoIs([person("Dr. Lee Dental", 1)], "Lee")).toBe("Dr. Lee Dental");
  });
});

describe("a whole wish", () => {
  const WISH = { who: "", what: "the test was positive" };
  const askFor = async (name: string, { people = [], saved = {}, mayLook = true }: { readonly people?: readonly PretendContact[]; readonly saved?: Readonly<Record<string, string>>; readonly mayLook?: boolean }) => {
    let gives: unknown;
    await withWishes(async (service, dir) => {
      service.brain = () => inOrder({ CALL: name, KIND: "person", TASK: "Tell them that the test was positive.", FIRST: "The test was positive." });
      if (mayLook) fs.writeFileSync(path.join(dir, "may-look-into-contacts"), "yes\n");
      for (const [number, called] of Object.entries(saved)) nameNumber(dir, number, called);
      const desk = createWishDesk({ dataDir: dir, macName: () => Promise.resolve("Rose"), contacts: contactsWith(people) });
      const answer = await desk.ask({ ...WISH, who: name });
      gives = answer.ok ? answer.gives : answer;
    });
    return gives;
  };
  const shown = (...names: readonly (readonly [string, number])[]) => names.map(([name, at]) => ({ name, number: numberOf(at) }));

  test("for Mom does not go to the mother of somebody else without a question, from the Contacts and from the saved names", async () => {
    expect(await askFor("Mom", { people: [person("Emma's Mom", 1)] })).toMatchObject({ state: "choose", found: shown(["Emma's Mom", 1]) });
    expect(await askFor("Mom", { saved: { [numberOf(1)]: "Emma's Mom" } })).toMatchObject({ state: "choose", found: shown(["Emma's Mom", 1]) });
    expect(await askFor("Mom", { saved: { [numberOf(1)]: "Mom" } })).toMatchObject({ state: "ready", places: shown(["Mom", 1]) });
  }, 30_000);

  test("for one of two people with one name asks again each time, whoever was picked the last time", async () => {
    const two = [person("Dave Example", 1), person("Dave Example", 2), person("Dave Sample", 3)];
    expect(await askFor("Dave Example", { people: two })).toMatchObject({ state: "choose", found: shown(["Dave Example", 1], ["Dave Example", 2]) });
    expect(await askFor("Dave Example", { people: two, saved: { [numberOf(1)]: "Dave Example" } })).toMatchObject({ state: "choose", found: shown(["Dave Example", 1], ["Dave Example", 2]) });
    expect(await askFor("Mom", { people: [person("Mom", 1), person("Mother", 2)], saved: { [numberOf(1)]: "Mom" } })).toMatchObject({ state: "choose", found: shown(["Mom", 1], ["Mother", 2]) });
  }, 30_000);

  test("goes to the picked one at once when nobody else has exactly this name, and never asks the Mac for a permission about a saved name", async () => {
    const people = [person("Mom", 1), person("Mom (Sam's)", 2)];
    const saved = { [numberOf(1)]: "Mom" };
    expect(await askFor("Mom", { people, saved })).toMatchObject({ state: "ready", places: shown(["Mom", 1]) });
    expect(await askFor("Mom", { people: [person("Mom", 7)], saved, mayLook: false })).toMatchObject({ state: "ready", places: shown(["Mom", 1]) });
  }, 30_000);

  test("shows at most five people, and asks for the whole name when there are more", async () => {
    const many = Array.from({ length: 6 }, (_, at) => person("Dave Example", at));
    expect(await askFor("Dave Example", { people: many, saved: { [numberOf(0)]: "Dave Example" } })).toMatchObject({ state: "ask", question: "6 people in your Contacts are called Dave Example. Which one? Write the whole name." });
  }, 30_000);
});
