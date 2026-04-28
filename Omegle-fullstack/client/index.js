import { io } from 'socket.io-client';

// FIX: phrases array was missing — caused a ReferenceError crash on load
const phrases = [
  "Finding u a human....",
  "Scanning the campus...",
  "Pinging verified peers...",
  "Almost there...",
  "Connecting neurons...",
  "Searching the void...",
  "Your match is loading...",
  "Hold tight, human incoming...",
];

const chatBox = document.getElementById('chat-box');
const chatInput = document.getElementById('chat-input');
const skipBtn = document.getElementById('skip-btn');
const logoutBtn = document.getElementById('logout-btn');
const sendBtn = document.getElementById('send-btn');
const funnyLabel = document.getElementById('funny-phrase');
const matchScreen = document.getElementById('matchmaker-screen');
const matchStatus = document.getElementById('match-status');
const myVideo = document.getElementById('my-video');
const strangerVideo = document.getElementById('video');

let peer, remoteSocket, type, roomid;

let pIdx = 0;
setInterval(() => { if (funnyLabel) funnyLabel.innerText = phrases[pIdx++ % phrases.length]; }, 3000);

const token = sessionStorage.getItem('google_token');
if (!token) window.location.href = '/';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:8000';
const socket = io(SERVER_URL, { auth: { token } });

socket.on("connect_error", () => {
  alert("COLLEGE STUDENTS ONLY");
  window.location.href = '/';
});

skipBtn.onclick = () => window.location.reload();
logoutBtn.onclick = () => { sessionStorage.removeItem('google_token'); window.location.href = '/'; };

socket.emit('start', (status) => {
  console.log("Queue status:", status);
});

// FIX: Role is now received via a dedicated event instead of the broken cb() approach
socket.on('role', (p) => {
  type = p;
  console.log("Assigned role:", type);
});

socket.on('remote-socket', (id) => {
  remoteSocket = id;
  if (matchStatus) matchStatus.innerText = "PEER_CONNECTED";
  if (matchScreen) matchScreen.style.transform = 'translateY(-100%)';

  peer = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
  });

  peer.onicecandidate = e => {
    if (e.candidate) socket.emit('ice:send', { candidate: e.candidate, to: remoteSocket });
  };

  peer.ontrack = e => { strangerVideo.srcObject = e.streams[0]; };

  navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(stream => {
    myVideo.srcObject = stream;
    stream.getTracks().forEach(track => peer.addTrack(track, stream));

    // Only p1 creates the offer; p2 waits for sdp:reply
    if (type === 'p1') {
      peer.createOffer()
        .then(o => peer.setLocalDescription(o))
        .then(() => socket.emit('sdp:send', { sdp: peer.localDescription }));
    }
  });
});

socket.on('sdp:reply', async ({ sdp }) => {
  await peer.setRemoteDescription(new RTCSessionDescription(sdp));
  if (type === 'p2') {
    const a = await peer.createAnswer();
    await peer.setLocalDescription(a);
    socket.emit('sdp:send', { sdp: peer.localDescription });
  }
});

socket.on('ice:reply', ({ candidate }) => {
  if (candidate) peer.addIceCandidate(new RTCIceCandidate(candidate));
});

socket.on('roomid', id => {
  roomid = id;
  console.log("Room Assigned:", roomid);
});

// FIX: notify user when the peer disconnects mid-session
socket.on('peer-disconnected', () => {
  if (matchStatus) matchStatus.innerText = "PEER_DISCONNECTED";
  appendMessage('Peer disconnected.', 'system');
  if (strangerVideo) strangerVideo.srcObject = null;
});

// FIX: use a helper that creates text nodes to prevent XSS from chat input
function appendMessage(text, who) {
  const div = document.createElement('div');
  div.className = `msg msg-${who}`;
  div.textContent = text; // textContent, NOT innerHTML — prevents XSS
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function sendMessage() {
  const val = chatInput.value.trim();
  if (!val || !roomid) return;

  // FIX: server now derives the room from pairMap — no need to send roomid from client
  socket.emit('send-message', val);

  appendMessage(val, 'you');
  chatInput.value = '';
}

sendBtn.onclick = sendMessage;
chatInput.onkeypress = e => { if (e.key === 'Enter') sendMessage(); };

socket.on('get-message', (msg) => {
  appendMessage(msg, 'stranger');
});