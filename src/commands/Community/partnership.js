import { SlashCommandBuilder } from 'discord.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

export const PARTNERSHIP_AD = `🎄🚨 **EHNL | Emergency Hamburg Nederland 🇳🇱** 🚨🎄

Are you ready for an amazing roleplay experience in Emergency Hamburg? We are looking for you!

🔥 **Why join EHNL?**
- 🚔 A friendly Dutch roleplay community.
- 🤖 Our own unique EHNL Discord bot.
- 👑 An experienced and knowledgeable owner.
- 🚒 Fun and realistic roleplay sessions.
- 🤝 An active community where everyone is welcome!

🎅 **Celebrate the holidays with EHNL!**

Would you like to become part of our community?

🔗 **Join us here:**
https://discord.gg/JwpVKVq9n

🇳🇱 **EHNL – Your roleplay adventure starts here!**`;

export default {
  // Discord's 100 global commands are all taken.
  guildScoped: true,
  slashOnly: true,
  data: new SlashCommandBuilder()
    .setName('partnership')
    .setDescription('EHNL partnership')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('ad').setDescription('Post the EHNL advertisement in this channel')),

  async execute(interaction) {
    return InteractionHelper.safeReply(interaction, { content: PARTNERSHIP_AD, allowedMentions: { parse: [] } });
  },
};
