/** Badges only admins can grant (stored in users/{uid}.awards). Keep ids in sync with firestore.rules validAwards(). */
export interface AwardDef { id: string; name: string; emoji: string; description: string }

export const AWARDS: AwardDef[] = [
  { id: "top-giver", name: "Top Giver", emoji: "👑", description: "Recognised by the Grantly team as one of our most generous givers." },
  { id: "giver-of-the-month", name: "Giver of the Month", emoji: "🏆", description: "Chosen by the Grantly team as giver of the month." },
  { id: "community-hero", name: "Community Hero", emoji: "🦸", description: "Went above and beyond for the community." },
  { id: "founding-member", name: "Founding Member", emoji: "🌟", description: "Joined Grantly during the beta." },
  { id: "trusted-receiver", name: "Trusted", emoji: "🤝", description: "Wish owner reviewed and trusted by the Grantly team." },
];
