/**
 * Seeds the database with fictional sample data: six bills, officials, appointed drafters,
 * ~300 synthetic citizens, proposals, support, change requests and themes.
 * Everything here is sample data for development and demos.
 */
import { db } from "../src/lib/db";
import { hmac, sha256 } from "../src/lib/crypto";
import { REGIONS, stageIndex, type HouseStage } from "../src/lib/domain";
import { recordVersion } from "../src/lib/services/versions";
import { runChecks, openChangeRequest } from "../src/lib/services/drafting";
import { respondToProposal } from "../src/lib/services/merge";
import { createProposal, createReply, toggleSupport } from "../src/lib/services/proposals";
import { article108Screen } from "../src/lib/services/gazettement";
import { appealRemoval, escalateProposal, moderateProposal, reportProposal } from "../src/lib/services/moderation";
import { toggleFollow } from "../src/lib/services/notifications";
import { DEMO_ACCOUNTS } from "../src/lib/demo";


const DAY = 86_400_000;
const days = (n: number) => new Date(Date.now() + n * DAY);

/** Deterministic PRNG so every seed produces the same data. */
let s = 42;
const rand = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

type C = [key: string, part: string, heading: string, text: string, plain: string];
interface SeedBill { slug: string; title: string; summary: string; sponsor: string; committee: string; tags: string; stage: HouseStage; gazetted: number; firstReading: number; closes: number; clauses: C[] }

const BILLS: SeedBill[] = [
  {
    slug: "public-data-access", title: "Public Data Access Bill, 2026", stage: "public_input", gazetted: -11, firstReading: 6, closes: 11,
    summary: "Requires public institutions to publish non-personal datasets in open, machine-readable formats and gives everyone a right to request data.",
    sponsor: "Minister for Communications", committee: "Committee on Communications", tags: "Technology,Transparency",
    clauses: [
      ["s1", "Part I — Preliminary", "Short title and commencement", "This Act may be cited as the Public Data Access Act, 2026 and shall come into force on a date the Minister may, by legislative instrument, appoint.", "Names the law and lets the Minister decide the start date through a legislative instrument."],
      ["s2", "Part I — Preliminary", "Object", "The object of this Act is to promote transparency and accountability by requiring public institutions to publish non-personal datasets in open, machine-readable formats.", "The purpose: government bodies should publish data (not about individuals) in formats computers can read."],
      ["s3", "Part I — Preliminary", "Application", "This Act applies to every public institution, including Ministries, Departments, Agencies and Metropolitan, Municipal and District Assemblies.", "Covers all government bodies, including every district assembly."],
      ["s4", "Part II — Publication of data", "Duty to publish", "(1) A public institution shall publish the datasets listed in the First Schedule within ninety days after the end of each financial year. (2) Datasets shall be published in an open, machine-readable format on the National Open Data Portal.", "Each year, institutions must publish listed data within 90 days, on one national website, in open formats."],
      ["s5", "Part II — Publication of data", "Exempt data", "A public institution shall not publish data that (a) identifies an individual; (b) would prejudice national security; or (c) is subject to legal professional privilege.", "Personal data, security-sensitive data and legal advice must not be published."],
      ["s6", "Part II — Publication of data", "Fees", "A public institution may charge a reasonable fee for access to a dataset published under section 4.", "Institutions could charge money to access the published data."],
      ["s7", "Part II — Publication of data", "Requests for data", "A person may request a dataset not yet published, and the public institution shall respond within thirty days of receipt of the request.", "Anyone can ask for data that is not yet published; the institution has 30 days to reply."],
      ["s8", "Part III — Oversight", "Monitoring", "The Data Commissioner shall monitor compliance with this Act and submit an annual report to Parliament.", "An official checks that institutions follow the law and reports to Parliament each year."],
      ["s9", "Part III — Oversight", "Offence", "A head of a public institution who fails to comply with section 4 commits an offence and is liable on summary conviction to a fine of not more than five hundred penalty units.", "Heads of institutions who do not publish can be fined."],
      ["s10", "Part III — Oversight", "Regulations", "The Minister may, by legislative instrument, make Regulations to give effect to this Act.", "The Minister can make detailed rules to implement the law."],
    ],
  },
  {
    slug: "community-water-management", title: "Community Water Management Bill, 2026", stage: "public_input", gazetted: -14, firstReading: 3, closes: 9,
    summary: "Gives community water boards legal status, sets tariff rules and protects rural boreholes from contamination.",
    sponsor: "Minister for Sanitation and Water Resources", committee: "Committee on Works and Housing", tags: "Water,Local government",
    clauses: [
      ["s1", "Part I — Community water boards", "Establishment of boards", "A District Assembly shall establish a Community Water Board for every community water system serving more than five hundred persons.", "Every water system serving 500+ people gets a local board."],
      ["s2", "Part I — Community water boards", "Composition", "A Board shall consist of not fewer than five and not more than nine members elected by the community.", "Boards have 5–9 members elected by the community."],
      ["s3", "Part II — Tariffs", "Tariff setting", "A Board may set tariffs for water supplied, subject to the approval of the District Assembly.", "Boards set water prices, but the District Assembly must approve them."],
    ],
  },
  {
    slug: "coastal-protection", title: "Coastal Erosion and Shoreline Protection Bill, 2026", stage: "public_input", gazetted: -8, firstReading: 9, closes: 13,
    summary: "Creates a coastal setback zone, regulates sand winning on beaches and funds sea-defence works for vulnerable communities.",
    sponsor: "Minister for Environment, Science and Innovation", committee: "Committee on Environment", tags: "Environment,Climate",
    clauses: [
      ["s1", "Part I — Setback zone", "Coastal setback zone", "No person shall erect a permanent structure within one hundred metres of the high-water mark without a permit issued under this Act.", "No permanent building within 100 m of the sea without a permit."],
      ["s2", "Part I — Setback zone", "Sand winning", "A person shall not win sand from a beach except under a licence issued by the Authority.", "Taking sand from beaches requires a licence."],
      ["s3", "Part II — Funding", "Shoreline Protection Fund", "There is established a Shoreline Protection Fund to finance sea-defence works and the relocation of affected households.", "Creates a fund for sea defences and moving affected families."],
    ],
  },
  {
    slug: "small-scale-mining", title: "Small-Scale Mining (Licensing Reform) Bill, 2026", stage: "committee", gazetted: -38, firstReading: -22, closes: -22,
    summary: "Digitises small-scale mining licences, introduces a reclamation bond and tightens penalties for mining in water bodies.",
    sponsor: "Minister for Lands and Natural Resources", committee: "Committee on Lands and Forestry", tags: "Mining,Environment",
    clauses: [
      ["s1", "Part I — Licensing", "Electronic licensing", "An application for a small-scale mining licence shall be made electronically through the Minerals Commission licensing portal.", "Licence applications go online."],
      ["s2", "Part I — Licensing", "Reclamation bond", "A licence holder shall deposit a reclamation bond of an amount prescribed by the Minerals Commission.", "Miners must pay a deposit to restore land later."],
      ["s3", "Part II — Offences", "Mining in water bodies", "A person who mines in or within fifty metres of a water body commits an offence.", "Mining in or near rivers and lakes is a crime."],
    ],
  },
  {
    slug: "road-traffic-amendment", title: "Road Traffic (Amendment) Bill, 2026", stage: "consideration", gazetted: -70, firstReading: -55, closes: -55,
    summary: "Introduces points-based licence penalties, camera enforcement and mandatory helmets for commercial motorbike riders.",
    sponsor: "Minister for Roads and Highways", committee: "Committee on Roads and Transport", tags: "Transport,Safety",
    clauses: [
      ["s1", "Part I — Licences", "Penalty points", "The Authority shall record penalty points against the licence of a driver convicted of an offence specified in the Schedule.", "Drivers get penalty points for listed offences."],
      ["s2", "Part I — Licences", "Camera enforcement", "Evidence from an approved traffic camera is admissible in proceedings for an offence under this Act.", "Traffic camera evidence can be used in court."],
    ],
  },
  {
    slug: "creative-arts-royalties", title: "Creative Arts Royalties Bill, 2026", stage: "passed", gazetted: -130, firstReading: -115, closes: -115,
    summary: "Sets up a transparent royalties collection system for musicians, film-makers and writers, with digital payment tracking.",
    sponsor: "Minister for Tourism, Arts and Culture", committee: "Committee on Youth, Sports and Culture", tags: "Culture,Economy",
    clauses: [
      ["s1", "Part I — Royalties", "Collective management", "A collective management organisation shall publish a statement of royalties collected and distributed at least once every quarter.", "Royalty collectors must publish statements every quarter."],
    ],
  },
];



type P = [bill: string, clause: string, type: string, text: string, reason: string, support: number, region?: string];
const PROPOSALS: P[] = [
  ["public-data-access", "s6", "delete", "", "Open data should be free. Fees will lock out students, journalists and small businesses — and contradict the “open format” promise in section 4.", 137, "Greater Accra"],
  ["public-data-access", "s6", "amend", "A public institution shall not charge a fee for access to a dataset published under section 4, but may recover the reasonable cost of preparing a dataset requested under section 7.", "Keeps published data free while allowing cost recovery for special requests.", 44],
  ["public-data-access", "s4", "amend", "(1) A public institution shall publish the datasets listed in the First Schedule within sixty days after the end of each financial year. (2) Datasets shall be published in an open, machine-readable format on the National Open Data Portal.", "Ninety days is too long; budget data is stale by then.", 29, "Ashanti"],
  ["public-data-access", "s7", "amend", "A person may request a dataset not yet published, and the public institution shall respond within fourteen days of receipt of the request.", "Align with the Right to Information Act, 2019 (Act 989), which uses fourteen days.", 113, "Northern"],
  ["public-data-access", "s9", "amend", "A head of a public institution who fails to comply with section 4 commits an offence and is liable on summary conviction to a fine of not more than one thousand penalty units.", "Five hundred penalty units is too small to change behaviour in large agencies.", 74, "Volta"],
  ["public-data-access", "s5", "insert", "(d) personal data contained in a dataset shall be anonymised in accordance with the Data Protection Act, 2012 (Act 843) before publication.", "Many useful datasets contain some personal data; anonymise rather than withhold everything.", 61, "Central"],
  ["public-data-access", "s3", "amend", "This Act applies to every public institution and to every traditional council that receives public funds.", "Traditional councils also receive public money.", 4, "Upper East"],
  ["public-data-access", "s2", "keep", "", "Clear and well-written. Please keep as is.", 18, "Western"],
  ["public-data-access", "s8", "amend", "The Data Commissioner shall monitor compliance with this Act and submit a report to Parliament every six months.", "Annual is too infrequent to catch problems early.", 10, "Bono"],
  ["community-water-management", "s3", "amend", "A Board may set tariffs for water supplied, subject to the approval of the District Assembly and a maximum tariff prescribed by the Public Utilities Regulatory Commission.", "Protect poor rural households from very high prices.", 96, "Savannah"],
  ["community-water-management", "s2", "insert", "At least two members of a Board shall be women.", "Women carry most of the water burden in our communities.", 47, "Upper West"],
  ["coastal-protection", "s2", "amend", "A person shall not win sand from a beach.", "Licences are abused; ban sand winning entirely.", 77, "Central"],
  ["small-scale-mining", "s3", "amend", "A person who mines in or within one hundred metres of a water body commits an offence.", "Fifty metres is not enough to protect rivers.", 150, "Western North"],
];

const THEMES: Record<string, [string, number][]> = {
  "public-data-access": [["Remove fees for open data", 181], ["Shorten the 30-day response time", 113], ["Stronger sanctions for non-compliance", 74], ["Anonymise personal data first", 61], ["Fund Assemblies to comply", 32]],
  "community-water-management": [["Cap tariffs for rural households", 96], ["Women on every water board", 47], ["Protect boreholes from mining", 39]],
  "coastal-protection": [["Ban beach sand winning outright", 77], ["Compensation for relocated households", 53]],
  "small-scale-mining": [["Ban mining in all water bodies", 150], ["Reclamation bond too low", 85], ["Local community consent", 64]],
  "road-traffic-amendment": [["Fair appeal process for camera fines", 70], ["Helmet subsidy for riders", 43]],
  "creative-arts-royalties": [["Publish royalty statements monthly", 101], ["Cover digital streaming", 90]],
};

const REFERENCES = [
  { citation: "Act 989, s.23", title: "Right to Information Act, 2019 (Act 989)", text: "An application for access to information shall be dealt with as soon as possible and in any case not later than fourteen days after the date of receipt of the application.", isSample: true },
  { citation: "Act 843", title: "Data Protection Act, 2012 (Act 843)", text: "A person who processes personal data shall ensure that the data is processed without infringing the privacy rights of the data subject, lawfully and in a reasonable manner.", isSample: true },
];

async function main() {
  // --on-deploy (used by vercel-build): seed only when SEED_DEMO_DATA=true and the database is empty;
  // otherwise skip quietly so the build carries on.
  const onDeploy = process.argv.includes("--on-deploy");
  if (onDeploy && process.env.SEED_DEMO_DATA !== "true") return;
  // The seed replaces ALL data. Refuse to touch a database that already has data unless asked to.
  const existing = await db.bill.count();
  if (onDeploy && existing > 0) {
    console.log(`SEED_DEMO_DATA is set, but the database already has ${existing} bills: not seeding.`);
    return;
  }
  if (existing > 0 && !process.argv.includes("--reset")) {
    console.error(`This database already has ${existing} bills. The seed replaces ALL data with sample data.\nRun "npm run db:seed:reset" only if you really mean to erase it.`);
    process.exit(1);
  }
  // Wipe in dependency order.
  // The audit log refuses DELETE (append-only); wiping a whole database uses TRUNCATE instead.
  await db.$executeRawUnsafe(`TRUNCATE "AuditEvent"`); await db.notification.deleteMany(); await db.follow.deleteMany(); await db.appeal.deleteMany(); await db.report.deleteMany(); await db.decision.deleteMany(); await db.changeRequestProposal.deleteMany();
  await db.changeRequest.deleteMany(); await db.aICheckRun.deleteMany(); await db.support.deleteMany(); await db.proposal.deleteMany();
  await db.appointment.deleteMany(); await db.theme.deleteMany(); await db.billVersion.deleteMany(); await db.plainSummary.deleteMany(); await db.clause.deleteMany();
  await db.billIdea.deleteMany(); await db.gazettementRequest.deleteMany(); await db.gazetteNotice.deleteMany(); await db.stageEvent.deleteMany();
  await db.billMember.deleteMany(); await db.sponsorship.deleteMany(); await db.affiliation.deleteMany();
  await db.bill.deleteMany(); await db.session.deleteMany(); await db.recoveryCode.deleteMany(); await db.verificationChallenge.deleteMany(); await db.user.deleteMany();
  await db.referenceDoc.deleteMany();

  await db.referenceDoc.createMany({ data: REFERENCES });

  const accounts = new Map<string, Awaited<ReturnType<typeof db.user.create>>>();
  for (const a of DEMO_ACCOUNTS) {
    const u = await db.user.create({
      data: {
        ghanaCardHash: hmac(a.card), phoneHash: hmac("0200000000"), region: a.region, fullName: a.fullName, role: a.role,
        title: "title" in a ? a.title : null, organisation: "organisation" in a ? a.organisation : null,
        displayMode: a.role === "citizen" && !("title" in a) && !("organisation" in a) ? "region" : "full",
      },
    });
    accounts.set(a.card, u);
  }
  const [citizen, mp, cso, expert, clerk, , speaker, majorityLeader, chair] = DEMO_ACCOUNTS.map((a) => accounts.get(a.card)!);
  // A second moderator, so seeded removals can be appealed to the demo moderator.
  const mod2 = await db.user.create({ data: { ghanaCardHash: hmac("seed-moderator-2"), phoneHash: hmac("seed-moderator-2"), region: "Greater Accra", role: "moderator", fullName: "Esi Mensah", title: "Moderation team (sample)", displayMode: "full" } });

  // Synthetic citizens, weighted towards populous regions.
  const weights = REGIONS.map((_, i) => 1 / (1 + i * 0.35));
  const wsum = weights.reduce((a, b) => a + b, 0);
  const pickRegion = () => { let r = rand() * wsum; for (let i = 0; i < REGIONS.length; i++) { r -= weights[i]; if (r <= 0) return REGIONS[i]; } return REGIONS[0]; };
  const synth: import("@prisma/client").User[] = [];
  for (let i = 0; i < 320; i++) {
    synth.push(await db.user.create({ data: { ghanaCardHash: hmac(`synthetic-${i}`), phoneHash: hmac(`synthetic-phone-${i}`), region: pickRegion() } }));
  }

  const bills = new Map<string, { id: string; slug: string }>();
  for (const b of BILLS) {
    const bill = await db.bill.create({
      data: {
        slug: b.slug, title: b.title, summary: b.summary, sponsor: b.sponsor, committee: b.committee, tags: b.tags, stage: b.stage,
        gazettedAt: days(b.gazetted), firstReadingAt: days(b.firstReading), inputOpensAt: days(b.gazetted), inputClosesAt: days(b.closes),
        clauses: { create: b.clauses.map(([key, part, heading, text], i) => ({ key, num: i + 1, part, heading, text, gazettedText: text, order: i })) },
        themes: { create: (THEMES[b.slug] ?? []).map(([label, count]) => ({ label, count })) },
      },
    });
    await recordVersion(db, bill, "1.0", "gazette");
    // Plain-language summaries: AI-drafted, checked and approved by the Clerk's Office.
    const made = await db.clause.findMany({ where: { billId: bill.id }, select: { id: true, key: true, text: true } });
    for (const c of made) {
      const plain = b.clauses.find(([key]) => key === c.key)?.[4];
      if (plain) await db.plainSummary.create({ data: { billId: bill.id, clauseId: c.id, text: plain, status: "approved", engine: "openai", model: "sample", sourceHash: sha256(c.text) /* clauseSourceHash in services/summaries.ts */, approvedById: clerk.id, approvedAt: days(b.gazetted) } });
    }
    // Government bills: the sponsoring Minister is named but not an account on the platform.
    await db.sponsorship.create({ data: { billId: bill.id, name: b.sponsor, role: "lead", acceptedAt: days(b.gazetted) } });
    await db.gazetteNotice.create({ data: { billId: bill.id, number: `Gazette No. ${100 + BILLS.indexOf(b)} (sample)`, publishedAt: days(b.gazetted), recordedById: clerk.id } });
    await db.stageEvent.create({ data: { billId: bill.id, stage: "gazetted", occurredAt: days(b.gazetted), recordedById: clerk.id } });
    if (stageIndex(b.stage) >= stageIndex("first_reading"))
      await db.stageEvent.create({ data: { billId: bill.id, stage: "first_reading", occurredAt: days(b.firstReading), reference: "Votes and Proceedings (sample)", recordedById: clerk.id } });
    bills.set(b.slug, bill);
  }

  // Verified capacities: MPs, a CSO, an expert, the Speaker's office, and both House leaders.
  const verified = { verifiedById: clerk.id, verifiedAt: days(-200) };
  const minorityLeader = await db.user.create({ data: { ghanaCardHash: hmac("seed-minority-leader"), phoneHash: hmac("seed-minority-leader"), region: "Northern", role: "leader", fullName: "Hon. Fatima Iddrisu", title: "Minority Leader (sample)", displayMode: "full" } });
  await db.affiliation.createMany({ data: [
    { userId: mp.id, kind: "mp", detail: "Sample North (sample constituency)", extra: "majority", ...verified },
    { userId: majorityLeader.id, kind: "mp", detail: "Sample Central (sample constituency)", extra: "majority", ...verified },
    { userId: majorityLeader.id, kind: "office", detail: "majority_leader", ...verified },
    { userId: minorityLeader.id, kind: "mp", detail: "Sample South (sample constituency)", extra: "minority", ...verified },
    { userId: minorityLeader.id, kind: "office", detail: "minority_leader", ...verified },
    { userId: speaker.id, kind: "office", detail: "speaker", ...verified },
    { userId: chair.id, kind: "mp", detail: "Sample East (sample constituency)", extra: "minority", ...verified },
    { userId: chair.id, kind: "office", detail: "committee_chair", extra: "Committee on Communications", ...verified },
    { userId: cso.id, kind: "cso", detail: "Open Data Coalition (sample)", ...verified },
    { userId: expert.id, kind: "expert", detail: "Legislative drafting", ...verified },
  ] });

  // A Track A draft: a private member's bill in its workspace, not yet before Parliament.
  const draft = await db.bill.create({
    data: {
      slug: "accessible-public-buildings", title: "Persons with Disability (Accessible Public Buildings) Bill, 2026",
      summary: "Requires new and renovated public buildings to meet accessibility standards and sets a timetable for existing buildings.",
      sponsor: "Hon. Kofi Asante (sample)", committee: "", tags: "Disability,Infrastructure",
      track: "draft", billType: "private_member", visibility: "invited", stage: "drafting",
      clauses: { create: [
        { key: "s1", num: 1, part: "Part I", heading: "Application", order: 0, text: "This Act applies to every building owned or occupied by a public institution and to every building open to the public." },
        { key: "s2", num: 2, part: "Part I", heading: "Accessibility standards", order: 1, text: "(1) A person shall not construct or renovate a building to which this Act applies unless the building meets the accessibility standards. (2) The Minister shall, by legislative instrument, prescribe the accessibility standards." },
        { key: "s3", num: 3, part: "Part I", heading: "Existing buildings", order: 2, text: "The owner of an existing building to which this Act applies shall make the building accessible within five years after the commencement of this Act." },
      ] },
    },
  });
  await recordVersion(db, draft, "0.1", "draft");
  await db.sponsorship.create({ data: { billId: draft.id, userId: mp.id, role: "lead", acceptedAt: days(-20) } });
  await db.sponsorship.create({ data: { billId: draft.id, userId: minorityLeader.id, role: "co", invitedById: mp.id } });
  await db.billMember.create({ data: { billId: draft.id, userId: cso.id, role: "contributor", invitedById: mp.id, acceptedAt: days(-15), interest: "Contributes data on building accessibility; no financial interest in construction." } });
  await db.stageEvent.create({ data: { billId: draft.id, stage: "drafting", occurredAt: days(-20), recordedById: mp.id } });
  await db.bill.update({ where: { id: draft.id }, data: { memorandum: JSON.stringify({
    policy: "Persons with disability have a right to enter and use public buildings on equal terms (Article 29 of the Constitution; Act 715).",
    defects: "Act 715 set a ten-year deadline for accessibility that passed in 2016 without standards or enforcement.",
  }) } });
  await db.draftSuggestion.create({ data: { billId: draft.id, clauseKey: "s3", kind: "amend", text: "The owner of an existing building to which this Act applies shall make the building accessible within three years after the commencement of this Act, and shall publish a plan for doing so within one year.", note: "Five years repeats the delay of Act 715. A published plan lets the public track progress.", authorId: cso.id, createdAt: days(-6) } });
  await db.draftComment.create({ data: { billId: draft.id, clauseKey: "s2", authorId: cso.id, body: "Should the standards cite the Ghana Building Code accessibility chapter rather than leave it all to an LI?", createdAt: days(-5) } });

  // A third draft whose sponsors have asked for gazettement: checked by the Clerk, advised by the committee, waiting for the Speaker.
  const tenancy = await db.bill.create({
    data: {
      slug: "tenancy-deposits", title: "Tenancy Deposits Protection Bill, 2026",
      summary: "Caps rent advances at six months and requires landlords to return deposits within fourteen days of a tenancy ending.",
      sponsor: "Hon. Kofi Asante (sample)", committee: "", tags: "Housing", track: "draft", billType: "private_member", visibility: "invited",
      stage: "gazettement_requested", currentVersion: "0.3", inputOpensAt: days(-60), inputClosesAt: days(-30),
      memorandum: JSON.stringify({
        policy: "Tenants should not have to pay years of rent in advance to secure a home, and deposits should come back promptly.",
        defects: "The Rent Act, 1963 (Act 220) limits advances to six months but has no workable remedy, so two-year advances are common.",
        remedy: "A clear cap with a civil remedy before the Rent Control Department, and a fourteen-day deadline for returning deposits.",
        need: "Rents in Accra and Kumasi have risen sharply and young workers are locked out of the market.",
      }),
      fiscalImpact: "The Bill places duties on landlords only. Rent Control already hears disputes; no new office, fund or charge on public funds is created.",
      legalOpinion: "The Bill is within the competence of a private member: it imposes no tax and makes no charge on the Consolidated Fund. Clause 3 should cross-refer to Act 220.",
      consultationReport: "312 citizens took part. Most supported the six-month cap; landlords asked for a longer deposit deadline, which we did not adopt, and for a defence where the tenant leaves damage, which we added in clause 2(2).",
      clauses: { create: [
        { key: "s1", num: 1, part: "Part I", heading: "Limit on rent advance", order: 0, text: "A landlord shall not demand or accept rent in advance for a period of more than six months." },
        { key: "s2", num: 2, part: "Part I", heading: "Return of deposits", order: 1, text: "(1) A landlord shall return a tenant's deposit within fourteen days after the tenancy ends. (2) A landlord may withhold the cost of repairing damage caused by the tenant, with a written account." },
        { key: "s3", num: 3, part: "Part I", heading: "Remedy", order: 2, text: "A tenant may apply to the Rent Control Department for an order for the refund of any amount taken in breach of this Act." },
      ] },
    },
  });
  for (const [n, label] of [["0.1", "First text"], ["0.2", "After consultation"], ["0.3", "Final text"]] as const) await recordVersion(db, tenancy, n, `draft: ${label}`);
  await db.sponsorship.create({ data: { billId: tenancy.id, userId: mp.id, role: "lead", acceptedAt: days(-90), signedOffVersion: "0.3", signedOffAt: days(-6) } });
  await db.sponsorship.create({ data: { billId: tenancy.id, userId: minorityLeader.id, role: "co", invitedById: mp.id, acceptedAt: days(-85), signedOffVersion: "0.3", signedOffAt: days(-7) } });
  for (const [stage, d] of [["drafting", -90], ["consultation", -60], ["readiness", -20], ["gazettement_requested", -6]] as const) await db.stageEvent.create({ data: { billId: tenancy.id, stage, occurredAt: days(d), recordedById: mp.id } });
  await db.gazettementRequest.create({ data: {
    billId: tenancy.id, requestedById: mp.id, frozenVersion: "0.3", createdAt: days(-6),
    article108Flags: JSON.stringify(article108Screen((await db.clause.findMany({ where: { billId: tenancy.id } })).map((c) => ({ key: c.key, num: c.num, heading: c.heading, text: c.text })))),
    clerkCheckedAt: days(-4), clerkCheckedById: clerk.id, committeeAdvice: "The Committee on Private Members' Bills advises that the Bill may proceed and is not a money bill.",
  } });

  // A second draft, open to citizens for public consultation.
  const consult = await db.bill.create({
    data: {
      slug: "community-libraries", title: "Community Libraries Bill, 2026",
      summary: "Requires every district assembly to run at least one free public library and sets minimum opening hours.",
      sponsor: "Hon. Kofi Asante (sample)", committee: "", tags: "Education,Local government",
      track: "draft", billType: "private_member", visibility: "public", stage: "consultation", currentVersion: "0.2",
      inputOpensAt: days(-4), inputClosesAt: days(17),
      memorandum: JSON.stringify({ policy: "Free access to books and the internet supports learning and the right to information." }),
      clauses: { create: [
        { key: "s1", num: 1, part: "Part I", heading: "Duty to provide a library", order: 0, text: "Every District Assembly shall establish and maintain at least one public library open to all residents free of charge." },
        { key: "s2", num: 2, part: "Part I", heading: "Opening hours", order: 1, text: "A public library established under section 1 shall open for not less than forty hours each week, including at least four hours on Saturday." },
        { key: "s3", num: 3, part: "Part I", heading: "Short title", order: 2, text: "This Act may be cited as the Community Libraries Act." },
      ] },
    },
  });
  await recordVersion(db, consult, "0.1", "draft: First text");
  await recordVersion(db, consult, "0.2", "draft: After the librarians' round");
  await db.sponsorship.create({ data: { billId: consult.id, userId: mp.id, role: "lead", acceptedAt: days(-30) } });
  await db.sponsorship.create({ data: { billId: consult.id, userId: majorityLeader.id, role: "co", invitedById: mp.id, acceptedAt: days(-28) } });
  for (const [stage, d] of [["drafting", -30], ["consultation", -4]] as const) await db.stageEvent.create({ data: { billId: consult.id, stage, occurredAt: days(d), recordedById: mp.id } });
  await db.billIdea.create({ data: { authorId: citizen.id, title: "Protect market traders from sudden evictions", problem: "Assemblies can clear market stalls with a few days' notice, and traders lose stock and income.", proposal: "Require at least 90 days' written notice and a relocation plan before a public market is cleared." } });

  // Proposals with support from distinct synthetic citizens.
  const created: string[] = [];
  for (const [i, [slug, key, type, text, reason, support, region]] of PROPOSALS.entries()) {
    const bill = bills.get(slug)!;
    const clause = await db.clause.findUniqueOrThrow({ where: { billId_key: { billId: bill.id, key } } });
    const pool = synth.filter((u) => !region || u.region === region);
    const author = (pool.length ? pool : synth)[Math.floor(rand() * (pool.length || synth.length))];
    const supporters = new Set<string>([author.id]);
    while (supporters.size < Math.min(support, synth.length)) supporters.add(synth[Math.floor(rand() * synth.length)].id);
    const p = await db.proposal.create({
      data: {
        billId: bill.id, clauseId: clause.id, authorId: author.id, type, text, reason, supportCount: supporters.size,
        createdAt: new Date(Date.now() - (i + 1) * 7 * 3600_000),
        supports: { create: [...supporters].map((userId) => ({ userId })) },
      },
    });
    created.push(p.id);
  }

  // Appointments: drafters for the open bills.
  const pda = bills.get("public-data-access")!;
  for (const [u, b] of [[mp, pda], [cso, pda], [expert, pda], [mp, bills.get("community-water-management")!], [expert, bills.get("coastal-protection")!]] as const)
    await db.appointment.create({ data: { userId: u.id, billId: b.id, appointedById: speaker.id, expiresAt: days(60) } });

  // Open change requests (rule-based checks at seed time; no AI calls).
  const crs = [
    { by: mp, key: "s6", title: "Remove access fees for published datasets", text: PROPOSALS[1][3], links: [created[0], created[1]],
      rationale: "Adopts the Open Data Coalition wording. Resolves the conflict between “open format” in section 4(2) and fees in section 6." },
    { by: cso, key: "s7", title: "Align response time with the Right to Information Act", text: PROPOSALS[3][3], links: [created[3]],
      rationale: "Consistency with Act 989 avoids two different deadlines for similar requests." },
    { by: expert, key: "s9", title: "Increase penalty for failure to publish", links: [created[4]],
      text: "A head of a public institution who fails to comply with section 4 commits an offence and is liable on summary conviction to a fine of not less than two hundred and fifty penalty units and not more than one thousand penalty units.",
      rationale: "Introduces a minimum fine and raises the maximum, responding to citizens who said the current fine is too small." },
  ];
  for (const c of crs) {
    const run = await runChecks(c.by, pda.slug, c.key, c.text, { useAI: false });
    await openChangeRequest(c.by, { billSlug: pda.slug, clauseKey: c.key, newText: c.text, rationale: c.rationale, checkRunId: run.checkRunId, proposalIds: c.links, title: c.title });
  }

  await respondToProposal(clerk, created[6], "not_adopted", "Outside the scope of this Bill. The Committee has referred the matter to the relevant Ministry for separate legislation.");

  // Moderation examples (screening runs rule-based only at seed time).
  const noAI = { useAI: false };
  const slug = "public-data-access";
  await createProposal(synth[3], { billSlug: slug, clauseKey: "s7", type: "amend", text: "A person may request a dataset not yet published, and the public institution shall respond within seven days of receipt of the request.", reason: "Thirty days is far too long. Call me on 024 555 0192 and I will explain how our district office handles requests." }, noAI);
  await reportProposal(synth[10], created[2], "off_topic", "This is about timing, not the duty itself");
  await reportProposal(synth[11], created[2], "spam");
  const offTopic = await createProposal(synth[20], { billSlug: slug, clauseKey: "s8", type: "keep", reason: "Fix the potholes on the Kintampo road before passing any more laws." }, noAI);
  await moderateProposal(mod2, offTopic.id, "remove", "off_topic", "This is about road repairs, not the Data Commissioner’s monitoring role.");
  await appealRemoval(synth[20], offTopic.id, "Monitoring should include infrastructure data like road conditions, which is why I raised it here.");
  const abenas = await createProposal(citizen, { billSlug: slug, clauseKey: "s9", type: "keep", reason: "Keep the offence clause. Heads of institutions must be accountable, otherwise nobody will publish anything." }, noAI);
  await moderateProposal(mod2, abenas.id, "remove", "other", "Removed in error during a test of the moderation tools; the author can appeal to restore it.");
  // Moderation console examples: a copy-and-paste flood, a burst of reports, an escalated case,
  // and a proposal sent back to the demo citizen to fix.
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
  for (const [i, u] of [synth[30], synth[31], synth[32]].entries()) {
    const flood = await createProposal(u, { billSlug: slug, clauseKey: "s6", type: "delete", reason: "Scrap all fees now. Visit www.opendata-ghana.example for the petition and sign today." }, noAI);
    await db.proposal.update({ where: { id: flood.id }, data: { createdAt: hoursAgo(14 - i) } });
  }
  const contested = await createProposal(synth[33], { billSlug: slug, clauseKey: "s9", type: "amend", text: "A head of a public institution who fails to comply with section 4 commits an offence and is personally liable to a fine of not more than five thousand penalty units or imprisonment.", reason: "Heads of institutions have hidden behind their offices for too long. Make them personally pay." }, noAI);
  for (const u of [synth[40], synth[41], synth[42]]) await reportProposal(u, contested.id, "abuse", "Hostile to public servants");
  const named = await createProposal(synth[34], { billSlug: slug, clauseKey: "s8", type: "keep", reason: "The current Data Commissioner has a conflict of interest through his brother’s firm, which holds government data contracts." }, noAI);
  await reportProposal(synth[43], named.id, "personal_info", "Makes an allegation about a named official’s family");
  await db.proposal.update({ where: { id: named.id }, data: { createdAt: hoursAgo(30) } });
  await escalateProposal(mod2, named.id, "Allegation against an identifiable official and a relative. Possible defamation; needs an admin and legal view.");
  const toFix = await createProposal(citizen, { billSlug: slug, clauseKey: "s7", type: "keep", reason: "Keep fourteen days. My cousin Kofi Boateng at the district office, 024 777 1234, says they cope fine." }, noAI);
  await moderateProposal(mod2, toFix.id, "return", "personal_info", "This includes another person’s name and phone number. Please remove them and resubmit; your point about the deadline is welcome.");
  await toggleFollow(citizen, "community-water-management");

  // Clause votes on the bills open for input. Each clause gets its own lean, and regions differ a little,
  // so the regional breakdown has something to show. Some clauses stay under the threshold of 10.
  const reasons: Record<string, string[]> = {
    support: ["This is clear and fair.", "We need this in our district.", "Good balance between openness and privacy."],
    oppose: ["Too vague; who decides what is reasonable?", "This will cost ordinary people money.", "The deadline is far too long."],
    unsure: ["I need to know how this will be enforced.", "Depends on what the regulations say."],
  };
  // Synthetic citizens joined months ago, so the flood detector treats them as established accounts.
  await db.user.updateMany({ where: { id: { in: synth.map((u) => u.id) } }, data: { createdAt: days(-120), verifiedAt: days(-120) } });
  const regionLean = new Map(REGIONS.map((r, i) => [r, ((i * 37) % 11) / 30 - 0.15]));
  let voteCount = 0;
  for (const b of BILLS.filter((x) => x.stage === "public_input")) {
    const bill = bills.get(b.slug)!;
    const clauses = await db.clause.findMany({ where: { billId: bill.id }, orderBy: { order: "asc" } });
    for (const [ci, c] of clauses.entries()) {
      const n = ci % 5 === 4 ? 6 : 25 + Math.floor(rand() * 140);
      const lean = rand() * 0.8 - 0.25;
      const voters = new Set<number>();
      while (voters.size < Math.min(n, synth.length)) voters.add(Math.floor(rand() * synth.length));
      const rows = [...voters].map((i) => {
        const u = synth[i];
        const x = rand() + lean + (regionLean.get(u.region as (typeof REGIONS)[number]) ?? 0);
        const stance = x > 0.6 ? "support" : x < 0.3 ? "oppose" : "unsure";
        const reason = rand() < 0.25 ? reasons[stance][Math.floor(rand() * reasons[stance].length)] : null;
        const at = new Date(Date.now() - (2 + rand() * 200) * 3600_000);
        return { billId: bill.id, clauseId: c.id, userId: u.id, stance, reason, createdAt: at, updatedAt: at };
      });
      await db.clauseVote.createMany({ data: rows });
      voteCount += rows.length;
    }
  }
  // A vote flood for the moderation console: 45 brand-new accounts all opposing the fees clause in the last hour.
  const fees = await db.clause.findUniqueOrThrow({ where: { billId_key: { billId: pda.id, key: "s6" } } });
  for (let i = 0; i < 45; i++) {
    const at = new Date(Date.now() - rand() * 50 * 60_000);
    const u = await db.user.create({ data: { ghanaCardHash: hmac(`seed-flood-${i}`), phoneHash: hmac(`seed-flood-${i}`), region: "Greater Accra", createdAt: new Date(at.getTime() - 20 * 60_000), verifiedAt: new Date(at.getTime() - 20 * 60_000) } });
    await db.clauseVote.create({ data: { billId: pda.id, clauseId: fees.id, userId: u.id, stance: "oppose", createdAt: at, updatedAt: at } });
  }
  // The demo citizen has voted on one clause.
  const s4 = await db.clause.findUniqueOrThrow({ where: { billId_key: { billId: pda.id, key: "s4" } } });
  await db.clauseVote.upsert({ where: { clauseId_userId: { clauseId: s4.id, userId: citizen.id } }, create: { billId: pda.id, clauseId: s4.id, userId: citizen.id, stance: "support", reason: "Ninety days is fine if it is enforced." }, update: {} });

  // A discussion under the most supported proposal on each open bill.
  for (const b of BILLS.filter((x) => x.stage === "public_input")) {
    const top = await db.proposal.findFirst({ where: { billId: bills.get(b.slug)!.id, moderation: "visible", parentId: null }, orderBy: { supportCount: "desc" } });
    if (!top) continue;
    const r1 = await createReply(synth[60], { proposalId: top.id, text: "Agreed. Our assembly already publishes some of this on paper, so going online should not be hard." }, noAI);
    await createReply(synth[61], { proposalId: top.id, text: "I disagree: smaller assemblies do not have the staff for this yet. Phase it in over three years." }, noAI);
    await createReply(synth[62], { proposalId: r1.id, text: "Which assembly is that? It would help to point to a working example in the committee report." }, noAI);
    for (const u of synth.slice(70, 70 + 4 + Math.floor(rand() * 8))) await db.support.create({ data: { proposalId: r1.id, userId: u.id } });
    await db.proposal.update({ where: { id: r1.id }, data: { supportCount: await db.support.count({ where: { proposalId: r1.id } }) } });
  }

  // Citizens taking part in the draft's public consultation.
  const lib1 = await createProposal(synth[50], { billSlug: "community-libraries", clauseKey: "s2", type: "amend", text: "A public library established under section 1 shall open for not less than forty hours each week, including at least four hours on Saturday and two evenings until 8 p.m.", reason: "Working people and students cannot visit during office hours." }, noAI);
  for (const u of synth.slice(51, 63)) await toggleSupport(u, lib1.id);
  await createProposal(synth[64], { billSlug: "community-libraries", clauseKey: "s1", type: "keep", reason: "Our district has no library at all. Keep this duty exactly as it is." }, noAI);
  // Bill ideas from the public; one adopted as the Community Libraries draft, with its author credited.
  const libDraft = await db.bill.findUniqueOrThrow({ where: { slug: "community-libraries" } });
  await db.billIdea.createMany({ data: [
    { authorId: citizen.id, title: "Free sanitary pads in public basic schools", tags: "Education,Health", createdAt: days(-12),
      problem: "Many girls miss several school days every month because their families cannot afford sanitary pads, and they fall behind in class.",
      proposal: "Require the Ghana Education Service to supply free sanitary pads in every public basic and junior high school, funded through the school capitation grant." },
    { authorId: cso.id, title: "Publish every public contract above GH₵1 million", tags: "Transparency,Procurement", createdAt: days(-6),
      problem: "Large public contracts are hard to find, so citizens and journalists cannot check what was bought, from whom, or at what price.",
      proposal: "Require every public body to publish contracts above GH₵1 million, with the price and the supplier, on one open website within 30 days of signing." },
    { authorId: synth[3].id, title: "Speed humps near every school on a highway", tags: "Transport,Safety", createdAt: days(-3),
      problem: "Children crossing highways to reach school are often hit by speeding vehicles, especially in towns the highway passes through.",
      proposal: "Make the Ghana Highway Authority put speed humps, signs and a marked crossing within 200 metres of every school gate on a highway." },
  ] });
  await db.billIdea.create({ data: { authorId: synth[7].id, title: "A library in every district", tags: "Education,Local government", createdAt: days(-50), status: "adopted", adoptedBillId: libDraft.id, adoptedById: mp.id,
    problem: "Most districts have no public library, so children and adults outside the big cities have nowhere to borrow books or study.",
    proposal: "Make each District Assembly run at least one free public library, with support from the Ghana Library Authority." } });

  // A minority view on the Road Traffic (Amendment) Bill's committee report.
  const road = bills.get("road-traffic-amendment")!;
  await db.minorityStatement.create({ data: { billId: road.id, authorId: minorityLeader.id, joinedBy: "Hon. Abla Dzifa (sample)", createdAt: days(-20),
    body: "We support safer roads, but we cannot support the report's recommendation to double spot fines for commercial drivers without a review of how fines are collected. The committee heard evidence that roadside collection invites abuse. We ask the House to require electronic payment of all fines before any increase takes effect." } });

  console.log(`Seeded ${BILLS.length} bills, ${await db.proposal.count()} proposals and replies, ${voteCount + 46} clause votes, ${await db.user.count()} users, ${crs.length} change requests, ${await db.notification.count()} notifications.`);
}

main().then(() => db.$disconnect()).catch(async (e) => { console.error(e); await db.$disconnect(); process.exit(1); });
