'use strict';
/**
 * discord.js biçimlendiricileri. Çıktı Discord'unkiyle aynıdır (bot kodu metinleri karşılaştırabilir);
 * gönderilirken Voxnup'a özgü olmayan işaretler (<@id>, <t:..>, [metin](adres), başlıklar) mesaj
 * metninde Voxnup karşılığına çevrilir (bkz. client.js convertMarkup).
 */
const TimestampStyles = Object.freeze({
    ShortTime: 't', LongTime: 'T', ShortDate: 'd', LongDate: 'D', ShortDateTime: 'f', LongDateTime: 'F', RelativeTime: 'R',
});
const HeadingLevel = Object.freeze({ One: 1, Two: 2, Three: 3 });

const bold = (s) => `**${s}**`;
const italic = (s) => `_${s}_`;
const strikethrough = (s) => `~~${s}~~`;
const spoiler = (s) => `||${s}||`;
const underline = (s) => `__${s}__`;
const inlineCode = (s) => `\`${s}\``;
const codeBlock = (lang, s) => (s === undefined ? `\`\`\`\n${lang}\n\`\`\`` : `\`\`\`${lang}\n${s}\n\`\`\``);
const quote = (s) => `> ${s}`;
const blockQuote = (s) => `>>> ${s}`;
const hideLinkEmbed = (url) => `<${url}>`;
const hyperlink = (text, url, title) => (title ? `[${text}](${url} "${title}")` : `[${text}](${url})`);
const userMention = (id) => `<@${id}>`;
const channelMention = (id) => `<#${id}>`;
const roleMention = (id) => `<@&${id}>`;
const chatInputApplicationCommandMention = (name, a, b, c) => {
    if (c !== undefined) return `</${name} ${a} ${b}:${c}>`;
    if (b !== undefined) return `</${name} ${a}:${b}>`;
    return `</${name}:${a}>`;
};
const formatEmoji = (id, animated) => (typeof id === 'object' && id ? `<${id.animated ? 'a' : ''}:_:${id.id}>` : `<${animated ? 'a' : ''}:_:${id}>`);
const heading = (s, level) => `${'#'.repeat(level || 1)} ${s}`;
const subtext = (s) => `-# ${s}`;
const unorderedList = (items) => items.map((x) => `- ${x}`).join('\n');
const orderedList = (items, start = 1) => items.map((x, i) => `${start + i}. ${x}`).join('\n');
function time(d, style) {
    let secs;
    if (d === undefined) secs = Math.floor(Date.now() / 1000);
    else if (d instanceof Date) secs = Math.floor(d.getTime() / 1000);
    else secs = Math.floor(Number(d));
    return style ? `<t:${secs}:${style}>` : `<t:${secs}>`;
}
const escapeMarkdown = (s) => String(s).replace(/([\\*_~`|>])/g, '\\$1');
const cleanContent = (s) => String(s);

const Formatters = Object.freeze({
    bold, italic, strikethrough, spoiler, underline, inlineCode, codeBlock, quote, blockQuote, hideLinkEmbed, hyperlink,
    userMention, channelMention, roleMention, chatInputApplicationCommandMention, formatEmoji, heading, subtext,
    unorderedList, orderedList, time, TimestampStyles,
});

module.exports = Object.assign({ Formatters, TimestampStyles, HeadingLevel, escapeMarkdown, cleanContent }, Formatters);
