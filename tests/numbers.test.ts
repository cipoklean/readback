import { expect, test } from "vitest";
import { normalize } from "../convex/lib/numbers";

test.each([
  ["twenty-five milligrams", "25 milligrams"],
  ["two five milligrams", "25 milligrams"],
  ["2, 5 milligrams", "25 milligrams"],
  ["one one two micrograms", "112 micrograms"],
  ["one twelve", "112"],
  ["two fifty", "250"],
  ["one oh five", "105"],
  ["one hundred and twelve", "112"],
  ["a hundred", "100"],
  ["fifteen hundred", "1500"],
  ["one thousand two hundred", "1200"],
  ["two thousand twenty-seven", "2027"],
  ["twenty twenty-seven", "2027"],
  ["two point five", "2.5"],
  ["zero point one two five", "0.125"],
  ["one two point five", "12.5"],
  ["one one two point five", "112.5"],
  ["point five", "0.5"],
  [".5 mg", "0.5 mg"],
  ["two and a half", "2.5"],
  ["half a milligram", "0.5 milligram"],
  ["1,000 mg", "1000 mg"],
  ["25mg", "25 mg"],
  ["50 \u00b5g", "50 mcg"],
  ["7:15 p.m.", "7:15 pm"],
  ["the fifth of January", "the 5th of january"],
  ["January twenty-first", "january 21th"],
  ["fifty, five", "50, 5"],
  ["fifteen one five", "15 15"],
  ["25 mg, 30 tablets", "25 mg, 30 tablets"],
  ["double five", "55"],
])("%s -> %s", (said, digits) => {
  expect(normalize(said)).toBe(digits);
});
