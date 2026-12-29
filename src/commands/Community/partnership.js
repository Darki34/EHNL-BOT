import { SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export const PARTNERSHIP_AD = `🎄🚨 **EHNL | Emergency Hamburg Nederland 🇳🇱** 🚨🎄

Ben jij klaar voor een geweldige Roleplay-ervaring in Emergency Hamburg? Dan zoeken wij jou!

🔥 **Waarom EHNL joinen?**
- 🚔 Een gezellige Nederlandse Roleplay-community.
- 🤖 Een eigen, unieke EHNL Discord-bot.
- 👑 Een Owner met veel ervaring en kennis.
- 🚒 Leuke en realistische Roleplay-sessies.
- 🤝 Een actieve community waar iedereen welkom is!

🎅 **Vier de feestdagen samen met EHNL!**

Wil jij onderdeel worden van onze community?

🔗 **Join ons hier:**
https://discord.gg/JwpVKVq9n

🇳🇱 **EHNL – Jouw Roleplay-avontuur begint hier!**`;

export default {
  // Discord's 100 global commands are all taken.
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('partnership')
    .setDescription('Partnerschap met EHNL')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('ad').setDescription('Plaats de EHNL-advertentie in dit kanaal')),

  async execute(interaction) {
    return InteractionHelper.safeReply(interaction, { content: PARTNERSHIP_AD, allowedMentions: { parse: [] } });
  },
};
