'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');

const start = html.indexOf('function schoolMessagesCacheKey(){');
const end = html.indexOf('\nasync function deleteSchoolMessage', start);
assert(start >= 0 && end > start, 'message cache implementation not found');
const loader = html.slice(start, end);
assert(loader.includes('dastyar_school_messages_cache_v1:'), 'cache must be isolated by role and username');
assert(loader.includes('now-cachedAt<300000'), 'successful message lists must be cached for five minutes');
assert(loader.includes('window.__dastyarMessagesCacheDirty===true'), 'Realtime invalidation must bypass the TTL');
assert(loader.includes('window.__dastyarMessagesRetryAt=Date.now()+60000'), 'failed fetches must have a retry cooldown');
assert(loader.includes('renderSchoolMessages(cachedRows,box)'), 'cached messages must remain visible on failures');
assert(loader.includes("forceMode!=='mutation'"), 'successful send/delete refreshes must bypass a prior read retry cooldown');
assert(loader.includes('پیام‌های قبلی در این دستگاه ذخیره نشده‌اند'), 'missing cache must not be presented as an empty message history');
assert(loader.includes('.limit(200)'), 'the existing 200-message safety limit must remain');
assert(loader.includes('window.__dastyarMessagesChangeSeq'), 'concurrent Realtime events must not be lost during a fetch');

const queueStart = html.indexOf('function queueDastyarDashboardRealtimeRefresh(table,payload){');
const queueEnd = html.indexOf('\nasync function flushDastyarDashboardRealtimeChanges', queueStart);
assert(queueStart >= 0 && queueEnd > queueStart, 'Realtime queue function not found');
const queue = html.slice(queueStart, queueEnd);
assert(queue.includes("if(table==='sa_messages')"), 'message events must invalidate the message cache');
assert(queue.includes('window.__dastyarMessagesCacheDirty=true'), 'message events must mark cached messages dirty');

assert(html.includes('onclick="loadSchoolMessages(\'manual\')"'), 'manual refresh button must bypass the cache');
assert(html.includes("await loadSchoolMessages('event')"), 'Realtime refresh must force one message refresh');
assert(html.includes("loadSchoolMessages('mutation')"), 'send/delete operations must refresh the message list');
console.log('Chat message cache egress regression checks passed (11 assertions).');
