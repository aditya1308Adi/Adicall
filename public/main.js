const Peer = require("simple-peer");
const serverUrl = window.SIGNALING_SERVER || window.location.origin;
const socket = io(serverUrl);

const videoGrid = document.querySelector("#videoGrid");
const localVideo = document.querySelector("#localVideo");
const participantCountEl = document.querySelector("#participantCount");
const filterSelect = document.querySelector("#filter");
const themeToggle = document.querySelector("#themeToggle");
const sessionFullModal = document.querySelector("#sessionFullModal");

const peers = {}; // id -> { peer, card }
let currentFilter = "none";
let localStream = null;

navigator.mediaDevices
  .getUserMedia({ video: { facingMode: "user" }, audio: true })
  .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: true }))
  .then((stream) => {
    localStream = stream;
    localVideo.srcObject = stream;

    socket.emit("join-room", "default");

    socket.on("all-users", (users) => {
      updateParticipantCount(users.length + 1);
      users.forEach((userToSignal) => {
        const peer = createPeer(userToSignal, socket.id, stream);
        peers[userToSignal] = { peer };
      });
    });

    socket.on("user-joined", (payload) => {
      const peer = addPeer(payload.signal, payload.callerID, stream);
      peers[payload.callerID] = { peer };
      updateParticipantCount(Object.keys(peers).length + 1);
    });

    socket.on("receiving-returned-signal", (payload) => {
      const item = peers[payload.id];
      if (item && item.peer) {
        item.peer.signal(payload.signal);
      }
    });

    socket.on("user-disconnected", (id) => {
      if (peers[id]) {
        if (peers[id].peer) peers[id].peer.destroy();
        delete peers[id];
      }
      removeVideoCard(id);
      updateParticipantCount(Object.keys(peers).length + 1);
    });

    socket.on("room-full", () => {
      sessionFullModal.style.display = "flex";
    });
  })
  .catch((err) => {
    console.error("Camera/Mic access denied:", err);
    alert("Camera and Microphone access are required for this video room.");
  });

function createPeer(userToSignal, callerID, stream) {
  const peer = new Peer({
    initiator: true,
    trickle: false,
    stream: stream,
    config: {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:global.stun.twilio.com:3478" },
      ],
    },
  });

  peer.on("signal", (signal) => {
    socket.emit("sending-signal", { userToSignal, callerID, signal });
  });

  peer.on("stream", (peerStream) => {
    addVideoCard(userToSignal, peerStream);
  });

  peer.on("data", (data) => {
    handlePeerData(userToSignal, data);
  });

  return peer;
}

function addPeer(incomingSignal, callerID, stream) {
  const peer = new Peer({
    initiator: false,
    trickle: false,
    stream: stream,
    config: {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:global.stun.twilio.com:3478" },
      ],
    },
  });

  peer.on("signal", (signal) => {
    socket.emit("returning-signal", { signal, callerID });
  });

  peer.on("stream", (peerStream) => {
    addVideoCard(callerID, peerStream);
  });

  peer.on("data", (data) => {
    handlePeerData(callerID, data);
  });

  peer.signal(incomingSignal);

  return peer;
}

function addVideoCard(id, peerStream) {
  if (document.querySelector(`#card-${id}`)) return;

  const card = document.createElement("div");
  card.className = "video-card";
  card.id = `card-${id}`;

  const video = document.createElement("video");
  video.id = `video-${id}`;
  video.className = "peer-video";
  video.srcObject = peerStream;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute("playsinline", "true");
  video.setAttribute("webkit-playsinline", "true");

  const overlay = document.createElement("div");
  overlay.className = "video-overlay";
  overlay.innerHTML = `<span>Peer (${id.substring(0, 5)})</span>`;

  card.appendChild(video);
  card.appendChild(overlay);
  videoGrid.appendChild(card);
  updateParticipantCount();

  video.play().catch((e) => console.log("Play error:", e));

  setTimeout(() => {
    sendFilterToPeer(id, currentFilter);
  }, 800);
}

function removeVideoCard(id) {
  const card = document.querySelector(`#card-${id}`);
  if (card) {
    card.remove();
  }
}

function handlePeerData(id, data) {
  try {
    const decoded = new TextDecoder("utf-8").decode(data);
    const videoEl = document.querySelector(`#video-${id}`);
    if (videoEl) {
      videoEl.style.filter = decoded;
    }
  } catch (err) {
    console.error("Error decoding peer filter:", err);
  }
}

function sendFilterToPeer(id, filter) {
  if (peers[id] && peers[id].peer && peers[id].peer.writable) {
    try {
      peers[id].peer.send(filter);
    } catch (e) {
      console.warn("Could not send filter to peer", id, e);
    }
  }
}

function broadcastFilter(filter) {
  currentFilter = filter;
  localVideo.style.filter = filter;
  Object.keys(peers).forEach((id) => {
    sendFilterToPeer(id, filter);
  });
}

let isMicMuted = false;
let currentFacingMode = "user";

const micBtn = document.querySelector("#micBtn");
const micIconOn = document.querySelector("#micIconOn");
const micIconOff = document.querySelector("#micIconOff");
const micText = document.querySelector("#micText");
const switchCamBtn = document.querySelector("#switchCamBtn");

micBtn.addEventListener("click", () => {
  if (localStream) {
    const audioTracks = localStream.getAudioTracks();
    if (audioTracks.length > 0) {
      isMicMuted = !isMicMuted;
      audioTracks[0].enabled = !isMicMuted;
      if (isMicMuted) {
        micBtn.classList.add("muted");
        micIconOn.style.display = "none";
        micIconOff.style.display = "inline";
        micText.textContent = "Unmute";
      } else {
        micBtn.classList.remove("muted");
        micIconOn.style.display = "inline";
        micIconOff.style.display = "none";
        micText.textContent = "Mute";
      }
    }
  }
});

switchCamBtn.addEventListener("click", async () => {
  if (!localStream) return;
  try {
    currentFacingMode = currentFacingMode === "user" ? "environment" : "user";
    const oldVideoTrack = localStream.getVideoTracks()[0];

    let newStream;
    try {
      newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { exact: currentFacingMode } },
        audio: false,
      });
    } catch (e) {
      newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: currentFacingMode },
        audio: false,
      });
    }

    const newVideoTrack = newStream.getVideoTracks()[0];

    if (oldVideoTrack) {
      localStream.removeTrack(oldVideoTrack);
      oldVideoTrack.stop();
    }
    localStream.addTrack(newVideoTrack);
    localVideo.srcObject = localStream;

    Object.values(peers).forEach(({ peer }) => {
      if (peer && oldVideoTrack && newVideoTrack) {
        try {
          peer.replaceTrack(oldVideoTrack, newVideoTrack, localStream);
        } catch (err) {
          console.warn("Peer replaceTrack warning:", err);
        }
      }
    });

    localVideo.style.transform =
      currentFacingMode === "user" ? "rotateY(180deg)" : "rotateY(0deg)";
  } catch (err) {
    console.error("Error switching camera:", err);
    alert("Could not switch camera. Your device may only have one camera.");
  }
});

filterSelect.addEventListener("change", (e) => {
  broadcastFilter(e.target.value);
});

themeToggle.addEventListener("change", (e) => {
  if (e.target.checked) {
    document.body.classList.add("light-theme");
  } else {
    document.body.classList.remove("light-theme");
  }
});

function updateParticipantCount() {
  const totalCards = videoGrid ? videoGrid.children.length : 1;
  if (participantCountEl) {
    participantCountEl.textContent = totalCards;
  }
  if (videoGrid) {
    videoGrid.dataset.count = totalCards;
  }
}

// Initial count setup
updateParticipantCount();
