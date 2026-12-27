export const audiences = {
  Everyone: "",
  Students: "student school education training tuition learner university",
  Businesses: "enterprise business licence company fee employer tax supplier",
  Farmers: "farmer farm agriculture crop land water soil",
  Workers: "employee work wage worker employment labour salary",
  Families: "family child household parent rent health housing",
  Journalists: "journalist media press research researcher information request publish dataset record",
};

export function rankClauses<T extends { num: number; heading: string; text: string }>(
  clauses: T[],
  question: string,
  audience: string,
) {
  const explicit = question.match(/(?:clause|section)\s*(\d+)/i);
  if (explicit) return clauses.filter((c) => c.num === Number(explicit[1]));
  const words = new Set(
    (question + " " + audience)
      .toLowerCase()
      .match(/[a-z]{3,}/g)
      ?.filter(
        (w) =>
          ![
            "what",
            "how",
            "this",
            "the",
            "does",
            "for",
            "can",
            "will",
            "are",
            "and",
            "would",
            "affect",
            "bill",
            "about",
            "who",
            "with",
            "from",
            "have",
            "that",
            "explain",
          ].includes(w),
      ),
  );
  return clauses
    .map((c) => {
      const tokens = (c.heading + " " + c.heading + " " + c.text).toLowerCase().match(/[a-z]+/g) ?? [];
      return { c, score: tokens.reduce((n, t) => n + Number(words.has(t) || words.has(t.replace(/s$/, ""))), 0) };
    })
    .filter((r) => r.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((r) => r.c);
}
