// Tracks connected clients per match and fans each ball out to all of them.
const rooms = new Map();

export const hub = {
  join(matchId, client) {
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    rooms.get(matchId).add(client);
  },
  leave(matchId, client) {
    rooms.get(matchId)?.delete(client);
  },
  count(matchId) {
    return rooms.get(matchId)?.size || 0;
  },
  broadcast(matchId, msg) {
    const text = JSON.stringify(msg);
    for (const c of rooms.get(matchId) || []) {
      if (!c.ready) c.buf.push(msg); // still replaying: hold live balls
      else if (c.ws.readyState === 1) c.ws.send(text);
    }
  },
};
