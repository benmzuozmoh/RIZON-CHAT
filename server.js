const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    maxHttpBufferSize: 1e7, // 10MB
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Serve static files (HTML, CSS, JS)
app.use(express.static(path.join(__dirname, '.')));

// In-memory storage for global state
let roomUsers = {}; // { roomId: Set(socketIds) }
let onlineUsersData = {}; // { socketId: userData }

// Socket.io Logic
io.on('connection', (socket) => {
    console.log('A user connected: ' + socket.id);
    let currentRoom = null;

    // Join Room
    socket.on('joinRoom', ({ user }) => {
        const roomId = 'global';
        if (currentRoom) socket.leave(currentRoom);

        socket.join(roomId);
        currentRoom = roomId;

        if (!roomUsers[roomId]) roomUsers[roomId] = new Set();
        roomUsers[roomId].add(socket.id);

        if (user) {
            onlineUsersData[socket.id] = user;
        }

        io.to(roomId).emit('updateOnlineCount', roomUsers[roomId].size);
        io.emit('onlineUsersList', Object.values(onlineUsersData));
        console.log(`[ROOM] ${user ? user.name : 'Unknown'} joined global room`);
    });

    // Messaging
    socket.on('chatMessage', (msg) => {
        io.to('global').emit('message', msg);
    });

    // Profile & Sync
    socket.on('updateUser', ({ user }) => {
        if (onlineUsersData[socket.id]) {
            onlineUsersData[socket.id] = user;
            io.emit('onlineUsersList', Object.values(onlineUsersData));
        }
        socket.to('global').emit('userUpdated', user);
    });

    socket.on('deleteMessage', ({ msgId }) => {
        io.to('global').emit('deleteMessage', msgId);
    });

    // Typing
    socket.on('typing', ({ username }) => {
        socket.to('global').emit('userTyping', username);
    });

    socket.on('stopTyping', () => {
        socket.to('global').emit('userStopTyping');
    });

    // Games
    socket.on('gameAction', (data) => {
        io.to('global').emit('gameEvent', data);
    });

    // Handle Disconnect
    socket.on('disconnect', () => {
        if (currentRoom && roomUsers[currentRoom]) {
            roomUsers[currentRoom].delete(socket.id);
            io.to(currentRoom).emit('updateOnlineCount', Array.from(roomUsers[currentRoom]).length);
        }
        delete onlineUsersData[socket.id];
        io.emit('onlineUsersList', Object.values(onlineUsersData));
        console.log('User disconnected');
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});