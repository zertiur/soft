import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { OAuth2Client } from 'google-auth-library';
import { v4 as uuidv4 } from "uuid";

const client = new OAuth2Client("713957814095-43tt2hsk8egdiq30m0e6jkmsa0r561io.apps.googleusercontent.com");
const ALLOWED_DOMAINS = ["srmap.edu.in", "gmail.com"];

const PORT = process.env.PORT || 8000;
const io = new Server(createServer(express()).listen(PORT), { cors: { origin: "*" } });
console.log(`Server listening on port ${PORT}`);

io.use(async (socket, next) => {
  const token = socket.handshake.auth.token;
  try {
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: "713957814095-43tt2hsk8egdiq30m0e6jkmsa0r561io.apps.googleusercontent.com"
    });
    const domain = ticket.getPayload()?.email?.split('@')[1];
    if (domain && ALLOWED_DOMAINS.includes(domain)) return next();
    next(new Error("DENIED"));
  } catch { next(new Error("AUTH_FAIL")); }
});

let queue: string[] = [];

// Track peer pairs by socket id for fast lookup
const pairMap = new Map<string, { remote: string; roomid: string }>();

io.on("connection", (socket) => {

  socket.on("start", async (cb) => {
    queue.push(socket.id);

    if (queue.length >= 2) {
      const p1 = queue.shift()!;
      const p2 = queue.shift()!;
      const roomid = uuidv4();

      // FIX: Both sockets join the socket.io room so socket.to(roomid) works for chat
      const s1 = io.sockets.sockets.get(p1);
      const s2 = io.sockets.sockets.get(p2);
      if (s1) s1.join(roomid);
      if (s2) s2.join(roomid);

      pairMap.set(p1, { remote: p2, roomid });
      pairMap.set(p2, { remote: p1, roomid });

      io.to(p1).emit("remote-socket", p2);
      io.to(p2).emit("remote-socket", p1);
      io.to(p1).emit("roomid", roomid);
      io.to(p2).emit("roomid", roomid);

      // FIX: Assign roles via targeted emits — the old cb() approach was racy
      // because queue is mutated before cb() is called, always returning 'p2'
      io.to(p1).emit("role", "p1");
      io.to(p2).emit("role", "p2");
    }

    cb("waiting");
  });

  socket.on("sdp:send", ({ sdp }) => {
    const match = pairMap.get(socket.id);
    if (match) io.to(match.remote).emit("sdp:reply", { sdp });
  });

  socket.on("ice:send", ({ candidate, to }) => io.to(to).emit("ice:reply", { candidate }));

  // FIX: Use the server-side room for chat — no need to trust roomid from client
  socket.on("send-message", (msg: string) => {
    const match = pairMap.get(socket.id);
    if (match) socket.to(match.roomid).emit("get-message", msg);
  });

  socket.on("disconnect", () => {
    queue = queue.filter(id => id !== socket.id);
    const match = pairMap.get(socket.id);
    if (match) {
      io.to(match.remote).emit("peer-disconnected");
      pairMap.delete(match.remote);
    }
    pairMap.delete(socket.id);
  });
});