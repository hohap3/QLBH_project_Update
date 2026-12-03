// routes/aiChatRoutes.js
const express = require("express");
const router = express.Router();
const aiChatController = require("../controllers/aiChatController");

router.post("/chat", aiChatController.chat);

module.exports = router;
