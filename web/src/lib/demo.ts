/** Demo accounts. Card numbers are fake and only work with the mock identity provider. */
export const DEMO_ACCOUNTS = [
  { card: "GHA-000000001-1", role: "citizen", fullName: "Abena Nyarko", region: "Ashanti", label: "Citizen" },
  { card: "GHA-000000002-2", role: "citizen", fullName: "Hon. Kofi Asante", region: "Eastern", title: "MP · Committee on Communications (sample)", label: "Drafter (MP)" },
  { card: "GHA-000000003-3", role: "citizen", fullName: "Ama Owusu", region: "Greater Accra", organisation: "Open Data Coalition (sample)", label: "Drafter (CSO)" },
  { card: "GHA-000000006-6", role: "citizen", fullName: "Efua Boateng", region: "Central", title: "Legislative drafter (sample)", label: "Drafter (expert)" },
  { card: "GHA-000000004-4", role: "clerk", fullName: "Selorm Agbeko", region: "Volta", title: "Office of the Clerk · Merge Panel (sample)", label: "Merge Panel (Clerk)" },
  { card: "GHA-000000007-7", role: "moderator", fullName: "Yaw Darko", region: "Bono", title: "Moderation team (sample)", label: "Moderator" },
  { card: "GHA-000000005-5", role: "speaker", fullName: "Office of the Speaker", region: "Greater Accra", title: "Office of the Speaker (sample)", label: "Speaker & leadership" },
] as const;
