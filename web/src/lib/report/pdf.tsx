import { Document, Page, StyleSheet, Text, View, renderToBuffer, type Styles } from "@react-pdf/renderer";
import type { ReactNode } from "react";
import type { BillReport } from "../services/report";
import { groupingNote } from "../themes/note";
import { OUTCOME_LABEL, PROPOSAL_STATUS_LABEL, cap } from "../domain";

/**
 * The MP bill report as a PDF (A4). Uses the PDF standard fonts, so text is reduced to the characters
 * they carry (see pdfText); the web pages remain the full record.
 */

const C = { ink: "#0f1a14", ink2: "#2b3631", muted: "#5d6862", faint: "#8a948f", line: "#d3d8d5", soft: "#f7f8f7", brand: "#0a6b47", brandSoft: "#e6f3ec", gold: "#9a6b00", goldSoft: "#fbf3dc", red: "#b42318", blue: "#1f5fbf", violet: "#5b3fb8", violetSoft: "#f0ecfb" };
const TYPE_COLOR: Record<string, string> = { keep: C.brand, amend: C.blue, delete: C.red, insert: C.gold };
const STANCE_COLOR = { support: C.brand, oppose: C.red, unsure: C.faint } as const;
const TYPE_LABEL: Record<string, string> = { keep: "Keep", amend: "Amend", delete: "Delete", insert: "Insert" };

const s = StyleSheet.create({
  page: { paddingTop: 54, paddingBottom: 56, paddingHorizontal: 44, fontFamily: "Helvetica", fontSize: 9.5, color: C.ink },
  // Line height goes on each text (see T), not the page: on the page it hides the fixed footer (react-pdf).
  body: {},
  header: { position: "absolute", top: 22, left: 44, right: 44, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: C.faint, borderBottomWidth: 0.5, borderBottomColor: C.line, paddingBottom: 5 },
  footer: { position: "absolute", bottom: 22, left: 44, right: 44, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: C.faint, borderTopWidth: 0.5, borderTopColor: C.line, paddingTop: 5 },
  eyebrow: { fontSize: 8, color: C.brand, fontFamily: "Helvetica-Bold", letterSpacing: 1, textTransform: "uppercase" },
  title: { fontSize: 22, fontFamily: "Times-Bold", marginTop: 4, marginBottom: 6, lineHeight: 1.15 },
  lead: { fontSize: 11, fontFamily: "Times-Italic", color: C.ink2, marginBottom: 12 },
  h2: { fontSize: 13.5, fontFamily: "Helvetica-Bold", marginTop: 18, marginBottom: 6, color: C.ink },
  h3: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 3 },
  muted: { color: C.muted },
  small: { fontSize: 8, color: C.muted },
  meta: { flexDirection: "row", flexWrap: "wrap", borderTopWidth: 0.5, borderTopColor: C.line, marginBottom: 4 },
  metaCell: { width: "50%", flexDirection: "row", paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: C.line },
  metaKey: { width: 92, color: C.muted },
  metaVal: { flex: 1, fontFamily: "Helvetica-Bold" },
  box: { borderRadius: 4, padding: 9, marginVertical: 6 },
  label: { fontSize: 7.5, fontFamily: "Helvetica-Bold", letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 3 },
  kpis: { flexDirection: "row", marginTop: 4 },
  kpi: { flex: 1, borderWidth: 0.5, borderColor: C.line, borderRadius: 4, padding: 8, marginRight: 6 },
  kpiNum: { fontSize: 17, fontFamily: "Helvetica-Bold", lineHeight: 1.1, marginBottom: 3 },
  table: { borderTopWidth: 0.5, borderTopColor: C.line },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.line, paddingVertical: 3.5 },
  th: { fontFamily: "Helvetica-Bold", fontSize: 8, color: C.muted },
  barTrack: { height: 6, backgroundColor: "#eff2f0", borderRadius: 2, flexDirection: "row", overflow: "hidden" },
  clause: { borderTopWidth: 1, borderTopColor: C.ink, paddingTop: 8, marginTop: 14 },
  legal: { fontFamily: "Times-Roman", fontSize: 9.5, color: C.ink2, marginBottom: 4 },
  quote: { borderLeftWidth: 2, paddingLeft: 7, marginTop: 6 },
  pill: { fontSize: 7, fontFamily: "Helvetica-Bold", lineHeight: 1, paddingHorizontal: 4, paddingTop: 2.5, paddingBottom: 1.5, borderRadius: 3, marginRight: 5, color: "#fff" },
});

/** Letters the standard PDF fonts do not carry, mapped to the nearest they do (Ghanaian letters included). */
const SUBST: Record<string, string> = { "Ɛ": "E", "ɛ": "e", "Ɔ": "O", "ɔ": "o", "Ŋ": "Ng", "ŋ": "ng", "Ʒ": "Z", "ʒ": "z", "→": "->", "≥": ">=", "≤": "<=", "−": "-", "‐": "-", "‑": "-", " ": " ", " ": " ", " ": " " };
const WINANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
export function pdfText(input: string): string {
  let out = "";
  for (const ch of input) {
    const code = ch.codePointAt(0)!;
    if (ch === "\n" || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WINANSI_EXTRA.has(ch)) out += ch;
    else if (SUBST[ch] !== undefined) out += SUBST[ch];
    else {
      const base = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      out += [...base].every((b) => b.codePointAt(0)! <= 0xff) ? base : "";
    }
  }
  return out;
}

/** Text with every string child reduced to what the standard fonts can draw. */
const T = ({ children, style, break: brk, minPresenceAhead }: { children: ReactNode; style?: Styles[string] | Styles[string][]; break?: boolean; minPresenceAhead?: number }) => {
  const parts = Array.isArray(children) ? children : [children];
  const plain = parts.every((p) => typeof p === "string" || typeof p === "number" || p === false || p == null);
  // react-pdf resolves a line height against the text's own font size, not an inherited one, so set both here.
  const styles = [{ fontSize: 9.5, lineHeight: 1.4 }, ...(Array.isArray(style) ? style : style ? [style] : [])];
  return <Text style={styles} break={brk} minPresenceAhead={minPresenceAhead}>{plain ? pdfText(parts.filter((p) => p !== false && p != null).join("")) : children}</Text>;
};
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Accra" }) : "Not set");
const num = (n: number) => n.toLocaleString("en-GB");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function Bar({ parts }: { parts: { value: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <View style={s.barTrack}>
      {total > 0 && parts.filter((p) => p.value > 0).map((p, i) => <View key={i} style={{ width: `${(p.value / total) * 100}%`, backgroundColor: p.color }} />)}
    </View>
  );
}

type Split = { support: number | null; oppose: number | null; unsure: number | null; total: number };
function VoteSplit({ v, label, width = 120 }: { v: Split; label: string; width?: number }) {
  const n = (x: number | null) => x ?? 0;
  return (
    <View style={[s.tr, { alignItems: "center" }]} wrap={false}>
      <T style={{ width }}>{label}</T>
      <View style={{ flex: 1, marginRight: 10 }}><Bar parts={[{ value: n(v.support), color: STANCE_COLOR.support }, { value: n(v.unsure), color: STANCE_COLOR.unsure }, { value: n(v.oppose), color: STANCE_COLOR.oppose }]} /></View>
      <T style={{ width: 190, textAlign: "right", fontSize: 8.5 }}>{`${pct(n(v.support), v.total)}% support · ${pct(n(v.oppose), v.total)}% oppose · ${pct(n(v.unsure), v.total)}% unsure (${num(v.total)})`}</T>
    </View>
  );
}

function Meta({ k, v }: { k: string; v: string }) {
  return <View style={s.metaCell}><T style={s.metaKey}>{k}</T><T style={s.metaVal}>{v}</T></View>;
}

function Kpi({ n, label }: { n: string; label: string }) {
  return <View style={s.kpi}><T style={s.kpiNum}>{n}</T><T style={s.small}>{label}</T></View>;
}

function ReportDocument({ r }: { r: BillReport }) {
  const b = r.bill;
  const maxRegion = Math.max(1, ...r.regions.shown.map((x) => x.n), r.regions.combined?.n ?? 0);
  const withInput = r.clauses.filter((c) => c.proposals > 0);
  const voted = (c: BillReport["clauses"][number]) => (c.votes?.total ?? 0) > 0;
  const themed = (c: BillReport["clauses"][number]) => c.themes.themes.length > 0;
  const quiet = r.clauses.filter((c) => c.proposals === 0 && !c.amendments.length && !voted(c) && !themed(c));
  const detailed = r.clauses.filter((c) => c.proposals > 0 || c.amendments.length || voted(c) || themed(c));
  return (
    <Document title={pdfText(`${b.title}: report for Members of Parliament`)} author="Ghazette" subject="Public participation report" creator="Ghazette" producer="Ghazette">
      <Page size="A4" style={s.page} wrap>
        <View style={s.header} fixed>
          <T style={{ fontSize: 7.5 }}>Ghazette · Bill report for Members of Parliament</T>
          <T style={{ fontSize: 7.5 }}>{b.title}</T>
        </View>

        <View style={s.body}>
        <T style={s.eyebrow}>Bill report · {b.billType}{b.urgent ? " · Certified urgent" : ""}</T>
        <T style={s.title}>{b.title}</T>
        <T style={s.lead}>{b.summary}</T>

        <View style={s.meta}>
          <Meta k="Sponsor" v={b.sponsor} />
          <Meta k="Committee" v={b.committee} />
          <Meta k="Stage" v={`${b.stage} (${b.stageNumber} of ${b.stageCount})`} />
          <Meta k="Working draft" v={`Version ${b.version}`} />
          <Meta k="Gazetted" v={`${date(b.gazettedAt)}${b.notice ? ` · ${b.notice.number}` : ""}`} />
          <Meta k="First reading" v={date(b.firstReadingAt)} />
          <Meta k="Public input" v={b.inputOpensAt ? `${date(b.inputOpensAt)} to ${date(b.inputClosesAt)}` : "Not set"} />
          <Meta k="Input window" v={b.inputOpen ? "Open now" : "Closed"} />
        </View>

        {r.overview && (
          <View style={[s.box, { backgroundColor: C.violetSoft }]} wrap={false}>
            <T style={[s.label, { color: C.violet }]}>Plain-language overview · unofficial, not the law</T>
            <T>{r.overview.text}</T>
            {r.overview.stale && <T style={[s.small, { marginTop: 3 }]}>The bill has been amended since this overview was checked.</T>}
          </View>
        )}

        <T style={s.h2}>Public input at a glance</T>
        <View style={s.kpis}>
          <Kpi n={r.totals.participants === null ? `< ${r.minGroup}` : num(r.totals.participants)} label="verified participants" />
          <Kpi n={num(r.totals.proposals)} label="proposals published" />
          <Kpi n={num(r.totals.supporters)} label="endorsements of proposals" />
          <Kpi n={`${pct(r.totals.answered, r.totals.proposals)}%`} label="proposals answered" />
          <Kpi n={num(r.totals.adopted)} label="adopted in full or part" />
        </View>
        <T style={[s.small, { marginTop: 6 }]}>{`${withInput.length} of ${r.clauses.length} clauses received proposals. A participant is anyone who wrote or endorsed a published proposal on this bill and verified their identity; each counts once. Proposals can also come from people who have not verified; their endorsements are not counted.`}</T>

        {r.themes.length > 0 && (
          <View>
            <T style={s.h2} minPresenceAhead={80}>Main concerns in public input</T>
            <T style={[s.small, { marginBottom: 4 }]}>{`Proposals, replies and vote reasons on each clause, grouped into themes${r.themes.some((t) => t.grouping === "ai") ? " by AI" : r.themes.some((t) => t.grouping === "auto") ? " automatically, by shared keywords," : ""}${r.themes.some((t) => t.grouping) ? " and checked by a moderator, a drafter, a sponsor or the Clerk's Office before publication" : ""}. People counts each verified person once per theme. Only themes of at least ${r.minGroup} people are shown.`}</T>
            <View style={s.table}>
              {r.themes.map((t, i) => (
                <View key={i} style={s.tr} wrap={false}>
                  <T style={{ flex: 1, paddingRight: 6 }}>{t.label}</T>
                  <T style={[s.muted, { width: 150, paddingRight: 6, fontSize: 8.5 }]}>{t.clause ? `Clause ${t.clause}` : "Whole bill"}</T>
                  <T style={{ width: 100, textAlign: "right" }}>{`${num(t.people)} verified people`}</T>
                </View>
              ))}
            </View>
          </View>
        )}

        {r.votes && r.votes.participants > 0 && (
          <View>
            <T style={s.h2} minPresenceAhead={100}>Clause votes</T>
            <T style={[s.small, { marginBottom: 4 }]}>{`${num(r.votes.participants)} verified people voted support, oppose or unsure on clauses. Each person has one vote per clause. Clauses with fewer than ${r.votes.minGroup} votes show no split.`}</T>
            <View style={{ flexDirection: "row", marginBottom: 4 }}>
              {(["support", "unsure", "oppose"] as const).map((k) => <View key={k} style={{ flexDirection: "row", alignItems: "center", marginRight: 12 }}><View style={{ width: 8, height: 8, backgroundColor: STANCE_COLOR[k], marginRight: 4 }} /><T style={s.small}>{cap(k)}</T></View>)}
            </View>
            <View style={s.table}>
              {r.clauses.filter(voted).map((c) => c.votes!.suppressed
                ? <View key={c.key} style={s.tr} wrap={false}><T style={{ width: 150 }}>{`${c.num}. ${c.heading}`}</T><T style={[s.muted, { flex: 1, textAlign: "right", fontSize: 8.5 }]}>{`Fewer than ${r.votes!.minGroup} votes`}</T></View>
                : <VoteSplit key={c.key} v={c.votes!} label={`${c.num}. ${c.heading}${c.votes!.flagged ? " *" : ""}`} width={150} />)}
            </View>
            {r.clauses.some((c) => c.votes?.flagged) && <T style={[s.small, { marginTop: 3 }]}>* Moderators are reviewing unusual voting on this clause; read its result with care.</T>}
          </View>
        )}

        <View wrap={false}>
          <T style={s.h2}>Where participants live</T>
          {r.regions.totalShown ? (
            <View style={s.table}>
              {r.regions.shown.filter((x) => x.n > 0).map((x) => (
                <View key={x.label} style={[s.tr, { alignItems: "center" }]} wrap={false}>
                  <T style={{ width: 120 }}>{x.label}</T>
                  <View style={{ flex: 1, marginRight: 10 }}><Bar parts={[{ value: x.n, color: C.brand }, { value: maxRegion - x.n, color: "#eff2f0" }]} /></View>
                  <T style={{ width: 70, textAlign: "right" }}>{`${num(x.n)} (${pct(x.n, r.regions.total)}%)`}</T>
                </View>
              ))}
              {r.regions.combined && (
                <View style={[s.tr, { alignItems: "center" }]}>
                  <T style={{ width: 120, color: C.muted }}>{`${r.regions.combined.groups} other regions, combined`}</T>
                  <View style={{ flex: 1, marginRight: 10 }}><Bar parts={[{ value: r.regions.combined.n, color: C.faint }, { value: maxRegion - r.regions.combined.n, color: "#eff2f0" }]} /></View>
                  <T style={{ width: 70, textAlign: "right" }}>{`${num(r.regions.combined.n)} (${pct(r.regions.combined.n, r.regions.total)}%)`}</T>
                </View>
              )}
              {r.regions.shown.some((x) => x.n === 0) && <T style={[s.small, { marginTop: 4 }]}>{`No participants yet from: ${r.regions.shown.filter((x) => x.n === 0).map((x) => x.label).join(", ")}.`}</T>}
            </View>
          ) : <T style={s.muted}>{`Fewer than ${r.minGroup} people have taken part, so no breakdown by region is shown.`}</T>}
          <T style={[s.small, { marginTop: 4 }]}>{`Regions with fewer than ${r.minGroup} participants are combined with others so that no one can be identified. Region is where each person says they live.`}</T>
        </View>

        {r.steps.length > 0 && (
          <View wrap={false}>
            <T style={s.h2}>Steps in the House</T>
            <View style={s.table}>
              {r.steps.map((st, i) => (
                <View key={i} style={s.tr}><T style={{ width: 90 }}>{date(st.occurredAt)}</T><T style={{ width: 120, fontFamily: "Helvetica-Bold" }}>{st.stage}</T><T style={[{ flex: 1 }, s.muted]}>{st.reference ?? ""}</T></View>
              ))}
            </View>
          </View>
        )}

        <T style={s.h2} break>Clause by clause</T>
        <T style={s.small}>For each clause: the published plain-language summary, how people voted (overall and by region), the main concerns people raised, what the public proposed (by kind, with how many endorsements each kind drew), the most endorsed proposals in their authors&apos; words, and any amendment adopted. Proposals are quoted without names.</T>
        <View style={{ flexDirection: "row", marginTop: 6 }}>
          {Object.entries(TYPE_LABEL).map(([k, l]) => <View key={k} style={{ flexDirection: "row", alignItems: "center", marginRight: 12 }}><View style={{ width: 8, height: 8, backgroundColor: TYPE_COLOR[k], marginRight: 4 }} /><T style={s.small}>{l}</T></View>)}
        </View>

        {detailed.map((c) => (
          <View key={c.key} style={s.clause}>
            <View wrap={false} minPresenceAhead={80}>
              <T style={s.h3}>{`${c.num}. ${c.heading}`}</T>
              <T style={[s.small, { marginBottom: 4 }]}>{`${c.part}${c.changed ? " · amended since gazettement" : ""}`}</T>
            </View>
            {c.plain ? (
              <View style={[s.box, { backgroundColor: C.violetSoft, marginTop: 2 }]} wrap={false}>
                <T style={[s.label, { color: C.violet }]}>Plain-language summary · unofficial</T>
                <T>{c.plain.text}</T>
                {c.plain.stale && <T style={s.small}>Written for an earlier wording of this clause.</T>}
              </View>
            ) : <T style={s.legal}>{c.text.length > 700 ? `${c.text.slice(0, 699)}…` : c.text}</T>}

            {c.proposals > 0 && (
              <View wrap={false} style={{ marginTop: 4 }}>
                <View style={{ flexDirection: "row", marginBottom: 3 }}>
                  <T style={{ flex: 1, fontFamily: "Helvetica-Bold" }}>{`${num(c.proposals)} proposal${c.proposals === 1 ? "" : "s"}, ${num(c.support)} endorsement${c.support === 1 ? "" : "s"}`}</T>
                </View>
                <Bar parts={Object.keys(TYPE_LABEL).map((k) => ({ value: c.byType[k as keyof typeof c.byType].support + c.byType[k as keyof typeof c.byType].proposals, color: TYPE_COLOR[k] }))} />
                <View style={{ flexDirection: "row", marginTop: 3 }}>
                  {Object.entries(TYPE_LABEL).map(([k, l]) => {
                    const v = c.byType[k as keyof typeof c.byType];
                    return <T key={k} style={[s.small, { flex: 1 }]}>{`${l}: ${v.proposals} (${num(v.support)} endorsed)`}</T>;
                  })}
                </View>
              </View>
            )}

            {c.votes && !c.votes.suppressed && (
              <View style={{ marginTop: 6 }}>
                <T style={{ fontFamily: "Helvetica-Bold" }}>{`Votes: ${num(c.votes.total)}${c.votes.flagged ? " · unusual voting under review" : ""}`}</T>
                <VoteSplit v={c.votes} label="All regions" />
                {c.votes.regions.map((x) => <VoteSplit key={x.region} v={x} label={x.region} />)}
                {c.votes.other && <VoteSplit v={c.votes.other} label={`${c.votes.hiddenRegions} other regions`} />}
                {!c.votes.other && c.votes.hiddenRegions > 0 && <T style={s.small}>{`${c.votes.hiddenRegions} region${c.votes.hiddenRegions === 1 ? "" : "s"} with too few votes to show.`}</T>}
              </View>
            )}
            {c.votes?.suppressed && c.votes.total > 0 && <T style={[s.small, { marginTop: 4 }]}>{`Fewer than ${r.votes?.minGroup ?? 10} people voted on this clause, so no split is shown.`}</T>}

            {c.themes.themes.length > 0 && (
              <View style={{ marginTop: 6 }}>
                <T style={{ fontFamily: "Helvetica-Bold" }} minPresenceAhead={40}>{`Main concerns${groupingNote(c.themes.themes) ? ` (${groupingNote(c.themes.themes)})` : ""}`}</T>
                {c.themes.themes.map((t) => (
                  <View key={t.id} style={[s.quote, { borderLeftColor: C.violet }]} wrap={false}>
                    <View style={{ flexDirection: "row" }}><T style={{ flex: 1, fontFamily: "Helvetica-Bold" }}>{t.label}</T><T style={s.small}>{`${num(t.people)} verified people`}</T></View>
                    {t.summary ? <T style={s.muted}>{t.summary}</T> : null}
                    {t.quotes[0] ? <T style={[s.legal, { fontFamily: "Times-Italic", marginBottom: 0 }]}>{`“${t.quotes[0]}”`}</T> : null}
                  </View>
                ))}
                {c.themes.smaller > 0 && <T style={[s.small, { marginTop: 3 }]}>{`${c.themes.smaller} smaller theme${c.themes.smaller === 1 ? "" : "s"}, each from fewer than ${r.minGroup} people, not shown.`}</T>}
              </View>
            )}

            {c.top.map((p, i) => (
              <View key={i} style={[s.quote, { borderLeftColor: TYPE_COLOR[p.type] }]} wrap={false}>
                <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 2 }}>
                  <T style={[s.pill, { backgroundColor: TYPE_COLOR[p.type] }]}>{TYPE_LABEL[p.type].toUpperCase()}</T>
                  <T style={s.small}>{`${num(p.supportCount)} endorsement${p.supportCount === 1 ? "" : "s"} · ${PROPOSAL_STATUS_LABEL[p.status] ?? cap(p.status)}`}</T>
                </View>
                {p.text ? <T style={[s.legal, { marginBottom: 2 }]}>{`Suggested wording: “${p.text}”`}</T> : null}
                <T>{p.reason}</T>
                {p.reply && <T style={[s.small, { marginTop: 2 }]}>{`Response: ${p.reply}`}</T>}
              </View>
            ))}

            {c.amendments.map((a, i) => (
              // Not wrap={false}: a long clause's before and after wording must be able to run onto the next page.
              <View key={i} style={[s.box, { backgroundColor: C.brandSoft }]}>
                <T style={[s.label, { color: C.brand }]} minPresenceAhead={60}>{`Amendment adopted · version ${a.version} · ${a.source} · ${date(a.at)}`}</T>
                <T style={[s.small, { marginBottom: 2 }]}>Before</T>
                <T style={[s.legal, { textDecoration: "line-through", color: C.muted }]}>{a.oldText}</T>
                <T style={[s.small, { marginBottom: 2 }]}>After</T>
                <T style={s.legal}>{a.newText}</T>
              </View>
            ))}
          </View>
        ))}

        {quiet.length > 0 && (
          <View style={{ marginTop: 14 }}>
            <T style={s.h3}>Clauses with no public proposals</T>
            <T style={s.muted}>{quiet.map((c) => `${c.num}. ${c.heading}`).join(" · ")}</T>
          </View>
        )}

        <T style={s.h2} break>Decisions and amendments</T>
        {r.decisions.length ? (
          <View style={s.table}>
            <View style={s.tr}><T style={[s.th, { width: 110 }]}>Clause</T><T style={[s.th, { width: 90 }]}>Item</T><T style={[s.th, { width: 70 }]}>Decision</T><T style={[s.th, { flex: 1 }]}>Reason</T><T style={[s.th, { width: 34 }]}>Ver.</T></View>
            {r.decisions.map((d, i) => (
              <View key={i} style={s.tr} wrap={false}>
                <T style={{ width: 110, paddingRight: 4 }}>{d.clause}</T>
                <T style={{ width: 90, paddingRight: 4 }}>{`${d.item}\n${date(d.at)}`}</T>
                <T style={{ width: 70, color: d.outcome === "not_adopted" ? C.red : C.brand, fontFamily: "Helvetica-Bold" }}>{OUTCOME_LABEL[d.outcome] ?? d.outcome}</T>
                <T style={{ flex: 1, paddingRight: 4 }}>{d.reason}</T>
                <T style={{ width: 34 }}>{`v${d.version}`}</T>
              </View>
            ))}
          </View>
        ) : <T style={s.muted}>No decisions have been recorded on this bill yet.</T>}

        <View wrap={false}>
          <T style={s.h2}>About this report</T>
          <T style={{ marginBottom: 4 }}>Ghazette is a public participation platform. Anyone with an account can propose a change, but votes, endorsements and participant counts include only people who verified with a Ghana Card, and each card can verify one account. People choose whether to take part, so these figures show the views of those who did, not of the population: read them as evidence of concerns and arguments, not as a poll.</T>
          <T style={{ marginBottom: 4 }}>{`Plain-language summaries are unofficial. They are drafted with AI and checked by the bill's sponsor or the Clerk's Office before they are published. Themes are grouped by AI and checked by a moderator, a drafter, a sponsor or the Clerk's Office; quotes are from published proposals and replies, without names, and reasons given with votes are never quoted. Only the text of the bill has force of law.`}</T>
          <T style={{ marginBottom: 4 }}>{`Moderation on this bill: ${r.moderation.removed} proposal${r.moderation.removed === 1 ? "" : "s"} removed for breaking the community rules, ${r.moderation.held} waiting for review, ${r.moderation.restored} restored on appeal. Removed and waiting proposals are not counted here.`}</T>
          <T style={s.muted}>{`Privacy: this report names no participant and shows regional counts only for groups of ${r.minGroup} or more people. The full public record, including every proposal and decision, is on the bill's page on Ghazette.`}</T>
        </View>
        </View>
        <View style={s.footer} fixed>
          <T style={{ flex: 1, paddingRight: 10, fontSize: 7.5 }}>{`Generated ${date(r.generatedAt)}. Public input is the opinion of people who chose to take part, not a representative poll.`}</T>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function renderReportPdf(r: BillReport): Promise<Buffer> {
  return renderToBuffer(<ReportDocument r={r} />);
}
