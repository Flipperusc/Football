// A bulk INSERT does not promise to return section IDs in input order.
export async function reversedSections({ data }: { data: { sectionNo: number }[] }) {
  return data.map(({ sectionNo }) => ({ id: `game-${sectionNo}`, sectionNo })).reverse();
}
