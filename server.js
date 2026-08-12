const express = require('express')
const app = express()
const http = require('http').Server(app)
const io = require('socket.io')(http)
const port = process.env.PORT || 5173

app.use(express.static(__dirname + "/public"))

const MAX_PARTICIPANTS = 10
const usersInRoom = new Map() // socket.id -> roomID

io.on('connection', function (socket) {
    socket.on("join-room", function (roomID = "default") {
        const clientsInRoom = io.sockets.adapter.rooms.get(roomID)
        const numClients = clientsInRoom ? clientsInRoom.size : 0

        if (numClients >= MAX_PARTICIPANTS) {
            socket.emit("room-full")
            return
        }

        usersInRoom.set(socket.id, roomID)
        socket.join(roomID)

        const otherUsers = Array.from(clientsInRoom || []).filter(id => id !== socket.id)
        socket.emit("all-users", otherUsers)
    })

    socket.on("sending-signal", function (payload) {
        io.to(payload.userToSignal).emit("user-joined", {
            signal: payload.signal,
            callerID: payload.callerID
        })
    })

    socket.on("returning-signal", function (payload) {
        io.to(payload.callerID).emit("receiving-returned-signal", {
            signal: payload.signal,
            id: socket.id
        })
    })

    socket.on("disconnect", function () {
        const roomID = usersInRoom.get(socket.id)
        if (roomID) {
            usersInRoom.delete(socket.id)
            socket.to(roomID).emit("user-disconnected", socket.id)
        }
    })
})

const os = require('os')

function getLocalIP() {
    const interfaces = os.networkInterfaces()
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address
            }
        }
    }
    return 'localhost'
}

if (require.main === module) {
    http.listen(port, '0.0.0.0', () => {
        const ip = getLocalIP()
        console.log(`\n==================================================`)
        console.log(`  adicall Video Room is Running!`)
        console.log(`  - Local:   http://localhost:${port}`)
        console.log(`  - Mobile:  http://${ip}:${port} (connect phone to same Wi-Fi)`)
        console.log(`==================================================\n`)
    })
}

module.exports = app

