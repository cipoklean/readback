const SMALL: Record<string, number> = Object.fromEntries(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen"
    .split(" ")
    .map((word, i) => [word, i]),
);
SMALL.nought = SMALL.naught = 0;

const TENS: Record<string, number> = Object.fromEntries(
  "twenty thirty forty fifty sixty seventy eighty ninety".split(" ").map((word, i) => [word, 10 * (i + 2)]),
);

const ORDINALS =
  "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(
    " ",
  );

type NumberWord = { word: string; afterComma: boolean };
type Parsed = { text: string; size: "digit" | "pair" | "decimal" | "other"; afterComma: boolean };

const isSmall = (word?: string) => word !== undefined && word in SMALL;
const isTens = (word?: string) => word !== undefined && word in TENS;
const isScale = (word?: string) => word === "hundred" || word === "thousand";
const isNumberWord = (word?: string) => isSmall(word) || isTens(word) || isScale(word) || word === "point";

function parseRun(run: NumberWord[]): Parsed[] {
  const parsed: Parsed[] = [];
  let i = 0;
  const joined = (at: number) => run[at] !== undefined && !run[at].afterComma;

  const below100 = (): number | null => {
    const word = run[i]?.word;
    if (isTens(word)) {
      i++;
      const next = run[i]?.word;
      if (joined(i) && isSmall(next) && SMALL[next] > 0 && SMALL[next] < 10) {
        i++;
        return TENS[word] + SMALL[next];
      }
      return TENS[word];
    }
    if (isSmall(word)) {
      i++;
      return SMALL[word];
    }
    return null;
  };

  while (i < run.length) {
    const { afterComma } = run[i];
    if (isScale(run[i].word)) {
      parsed.push({ text: run[i].word, size: "other", afterComma });
      i++;
      continue;
    }
    let value = below100();
    let scaled = false;
    for (const [scale, factor] of [
      ["hundred", 100],
      ["thousand", 1000],
      ["hundred", 100],
    ] as const) {
      if (value === null || !joined(i) || run[i].word !== scale) continue;
      i++;
      scaled = true;
      const base =
        scale === "hundred" ? Math.floor(value / 1000) * 1000 + (value % 1000) * factor : value * factor;
      value = base + (joined(i) && !isScale(run[i].word) && run[i].word !== "point" ? (below100() ?? 0) : 0);
    }
    if (run[i]?.word === "point" && (value === null || joined(i))) {
      i++;
      let fraction = "";
      while (joined(i) && (isSmall(run[i].word) || isTens(run[i].word))) fraction += String(below100());
      if (fraction) {
        parsed.push({
          text: `${value ?? 0}.${fraction}`,
          size: value !== null && value < 10 ? "decimal" : "other",
          afterComma,
        });
        continue;
      }
      if (value === null) {
        parsed.push({ text: "point", size: "other", afterComma });
        continue;
      }
    }
    const size = scaled || value === null ? "other" : value < 10 ? "digit" : "pair";
    parsed.push({ text: String(value), size, afterComma });
  }
  return parsed;
}

function joinParsed(parsed: Parsed[]): string {
  const out: Parsed[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const current = parsed[i];
    const next = parsed[i + 1];
    if (current.size === "digit" && next?.size === "digit") {
      let text = current.text;
      while (parsed[i + 1]?.size === "digit") text += parsed[++i].text;
      if (parsed[i + 1]?.size === "decimal" && !parsed[i + 1].afterComma) text += parsed[++i].text;
      out.push({ ...current, text, size: "other" });
    } else if (current.size === "digit" && next?.size === "decimal" && !next.afterComma) {
      out.push({ ...current, text: current.text + next.text, size: "other" });
      i++;
    } else if (
      next?.size === "pair" &&
      !next.afterComma &&
      ((current.size === "digit" && current.text !== "0") || current.text === "20" || current.text === "19")
    ) {
      out.push({ ...current, text: current.text + next.text, size: "other" });
      i++;
    } else {
      out.push(current);
    }
  }
  return out.map((p, i) => (i === 0 ? "" : p.afterComma ? ", " : " ") + p.text).join("");
}

function wordsToDigits(text: string): string {
  const tokens = text.match(/[a-z']+|[^a-z']+/g) ?? [];
  let out = "";
  for (let i = 0; i < tokens.length; i++) {
    if (!isNumberWord(tokens[i])) {
      out += tokens[i];
      continue;
    }
    const run: NumberWord[] = [{ word: tokens[i], afterComma: false }];
    while (true) {
      const gap = tokens[i + 1];
      const next = tokens[i + 2];
      if (gap === undefined || next === undefined || !/^(?:,? +|-)$/.test(gap)) break;
      const afterComma = gap.includes(",");
      if (isNumberWord(next)) {
        run.push({ word: next, afterComma });
        i += 2;
      } else if (/^(?:oh|o)$/.test(next) && isNumberWord(tokens[i + 4]) && tokens[i + 3] === " ") {
        run.push({ word: "zero", afterComma });
        i += 2;
      } else if (
        next === "and" &&
        isScale(run.at(-1)?.word) &&
        tokens[i + 3] === " " &&
        isNumberWord(tokens[i + 4])
      ) {
        run.push({ word: tokens[i + 4], afterComma: false });
        i += 4;
      } else break;
    }
    out += joinParsed(parseRun(run));
  }
  return out;
}

export function normalize(text: string): string {
  let t = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u00b5\u03bc]g\b/g, "mcg")
    .replace(/\b([ap])\.\s?m\b\.?/g, "$1m")
    .replace(/\s+/g, " ")
    .trim();

  t = t
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/(^|[^\d.])\.(\d)/g, "$10.$2")
    .replace(/(\d)[- ]point[- ](?=\d)/g, "$1.")
    .replace(/(\d)(?=(?:mg|mcg|ug|g|ml|am|pm|milli|micro|grams?|units?|tab|cap|pill)[a-z]*\b)/g, "$1 ")
    .replace(/\b(double|triple) (\w+)/g, (_, times: string, word: string) =>
      Array(times === "double" ? 2 : 3)
        .fill(word)
        .join(" "),
    )
    .replace(/\ba (?=(?:hundred|thousand)\b)/g, "one ")
    .replace(/\b(\w+) and a half\b/g, (whole, word: string) =>
      isSmall(word) || isTens(word) ? `${word} point five` : /^\d+$/.test(word) ? `${word}.5` : whole,
    )
    .replace(/\b(?:one|a) half\b|\bhalf (?:of )?an?\b/g, "0.5")
    .replace(/(?<![\d.:/-])\d(?:,? +\d(?![\d:/-]|\.\d))+/g, (run) => run.replace(/\D/g, ""));

  t = t
    .replace(
      new RegExp(`\\b(twenty|thirty)[- ](${ORDINALS.slice(0, 9).join("|")})\\b`, "g"),
      (_, tens: string, unit: string) => `${TENS[tens] + ORDINALS.indexOf(unit) + 1}th`,
    )
    .replace(new RegExp(`\\b(${ORDINALS.join("|")})\\b`, "g"), (word) => `${ORDINALS.indexOf(word) + 1}th`)
    .replace(/\bthirtieth\b/g, "30th");

  return wordsToDigits(t);
}
