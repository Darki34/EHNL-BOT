const key = (guildId) => `guild:${guildId}:absences`;

export const ABSENCE_TYPES = {
  sick: { label: 'Ziek', emoji: '🤒', color: 'warning' },
  away: { label: 'Afwezig', emoji: '🌴', color: 'info' },
};

export async function getAbsences(client, guildId) {
  return (await client.db.get(key(guildId))) || {};
}

export async function setAbsence(client, guildId, userId, entry) {
  const absences = await getAbsences(client, guildId);
  absences[userId] = entry;
  await client.db.set(key(guildId), absences);
}

/** Returns false when the user was not registered as sick or absent. */
export async function clearAbsence(client, guildId, userId) {
  const absences = await getAbsences(client, guildId);
  if (!absences[userId]) return false;
  delete absences[userId];
  await client.db.set(key(guildId), absences);
  return true;
}
