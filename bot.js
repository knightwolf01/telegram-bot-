import "dotenv/config";
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import TelegramBot from "node-telegram-bot-api";
import User from "./src/models/User.js";
import connectDB from "./src/db/db.connect.js";
import { findNearbyHospitals } from "./src/api/places.js";
import { getAIResponse, analyzeImage, transcribeVoice } from "./src/services/AI.services.js";

const { BOT_TOKEN, SARVAM_API_KEY, MONGODB_URI, RENDER_EXTERNAL_URL, TELEGRAM_WEBHOOK_SECRET } = process.env;
if (!BOT_TOKEN || !SARVAM_API_KEY || !MONGODB_URI || (RENDER_EXTERNAL_URL && !TELEGRAM_WEBHOOK_SECRET)) {
    console.error("Set BOT_TOKEN, SARVAM_API_KEY, MONGODB_URI, and TELEGRAM_WEBHOOK_SECRET on Render.");
    process.exit(1);
}

await connectDB();
const bot = new TelegramBot(BOT_TOKEN);

//jb message aaye toh 
bot.on('text', async (msg) => {
    if (!msg.text) {
        return;
    }

    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const userMessage = msg.text;

    const user = await User.findOne({ telegramId: userId });

    if (userMessage.startsWith('/')) {
        const command = userMessage.split(' ')[0];

        switch (command) {
            case '/start':
                try {
                    if (user) {
                        bot.sendMessage(chatId, `Welcome back, ${msg.from.first_name}!`);
                    } else {
                        const newUser = new User({
                            telegramId: userId,
                            firstName: msg.from.first_name,
                            lastName: msg.from.last_name,
                            username: msg.from.username,
                            languageCode: msg.from.language_code
                        });
                        await newUser.save();
                        bot.sendMessage(chatId, `Hello, ${msg.from.first_name}! You have been registered.`);
                    }
                } catch (error) {
                    console.error('Error in /start command:', error);
                    bot.sendMessage(chatId, 'Sorry, something went wrong. Please try again later.');
                }
                break;

            case '/nearby':
                const locationKeyboard = {
                    keyboard: [[{ text: 'Share My Location', request_location: true }]],
                    one_time_keyboard: true,
                    resize_keyboard: true,
                };
                bot.sendMessage(chatId, 'To find nearby services, please share your location.', {
                    reply_markup: locationKeyboard
                });
                break;

            default:
                bot.sendMessage(chatId, "I don't recognize that command. Try /start or /nearby.");
                break;
        }
        return;
    }

    if (user) {
        try {
            const botResponse = await getAIResponse(user.conversationHistory, userMessage);

            const newConversationEntry = {
                userMessage: userMessage,
                botResponse: botResponse
            };

            user.conversationHistory.push(newConversationEntry);
            await user.save();

            bot.sendMessage(chatId, botResponse);
        } catch (error) {
            console.error('Error during AI conversation:', error);
            bot.sendMessage(chatId, 'Sorry, I am unable to respond at this time.');
        }
    } else {
        bot.sendMessage(chatId, "Welcome! It looks like you're new here. Please use the /start command to begin.");
    }
});

//jab location aaye 
bot.on('location', async (msg) => {
    const chatId = msg.chat.id;
    const { latitude, longitude } = msg.location;

    try {
        bot.sendMessage(chatId, 'Searching for nearby hospitals...');

        const hospitals = await findNearbyHospitals(latitude, longitude);

        if (hospitals && hospitals.length > 0) {
            const MAX_RESULTS = 10;
            const shown = hospitals.slice(0, MAX_RESULTS);

            let responseText = 'Here are some hospitals near your location:\n\n';

            shown.forEach((hospital, index) => {
                const name = hospital.name;

                const mapLink = `https://www.google.com/maps?q=${hospital.latitude},${hospital.longitude}`;

                responseText += `${index + 1}. *${name}*\n`;
                responseText += `   - [View on Map](${mapLink})\n\n`;
            });

            if (hospitals.length > MAX_RESULTS) {
                responseText += `Showing the first ${MAX_RESULTS} results.`;
            }

            bot.sendMessage(chatId, responseText, { parse_mode: 'Markdown' });

        } else {
            bot.sendMessage(chatId, 'Sorry, I could not find any hospitals near you.');
        }
    } catch (err) {
        console.error('Failed during location processing:', err);
        bot.sendMessage(chatId, 'Sorry, there was an error searching for hospitals.');
    }
});


//Voice feature 
bot.on('voice', async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    try {
        if (msg.voice.duration > 30) {
            await bot.sendMessage(chatId, 'Please send a voice message of 30 seconds or less.');
            return;
        }
        await bot.sendMessage(chatId, 'Processing your voice message...');
        const audio = await streamToBuffer(bot.getFileStream(msg.voice.file_id));
        const transcription = await transcribeVoice(audio);

        if (!transcription) {
            bot.sendMessage(chatId, "Sorry, I couldn't understand the audio. Please try speaking more clearly.");
            return;
        }

        // 5. We have the text! Now process it with your existing AI function
        const user = await User.findOne({ telegramId: userId });
        if (user) {
            const botResponse = await getAIResponse(user.conversationHistory, transcription);

            const newConversationEntry = {
                userMessage: transcription,
                botResponse: botResponse
            };
            user.conversationHistory.push(newConversationEntry);
            await user.save();

            bot.sendMessage(chatId, botResponse);
        } else {
            bot.sendMessage(chatId, "Welcome! Please use /start to register before sending messages.");
        }

    } catch (error) {
        console.error('Error processing voice message:', error);
        bot.sendMessage(chatId, 'Sorry, there was an error processing your voice message.');
    }
});

//image parsing feature 
bot.on('photo', async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;

    try {
        // 1. Let the user know you're processing their request
        bot.sendMessage(chatId, 'Processing your image...');

        // 2. Get the file ID and create a readable stream
        // Telegram sends multiple photo sizes; we usually want the largest one.
        const fileId = msg.photo[msg.photo.length - 1].file_id;
        const fileStream = bot.getFileStream(fileId);

        // 3. Convert the stream to a buffer
        const buffer = await streamToBuffer(fileStream);

        const user = await User.findOne({ telegramId: userId });

        const botResponse = await analyzeImage(user?.conversationHistory || [], buffer, msg.caption);

        // 5. Update conversation history and send response
        if (user) {
            const newConversationEntry = {
                userMessage: "[Image]", // Log that an image was sent
                botResponse: botResponse
            };
            user.conversationHistory.push(newConversationEntry);
            await user.save();
        }

        bot.sendMessage(chatId, botResponse);

    } catch (error) {
        console.error('Error processing image:', error);
        bot.sendMessage(chatId, 'Sorry, there was an error processing your image.');
    }
});


function streamToBuffer(stream) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        stream.on('data', (chunk) => chunks.push(chunk));
        stream.on('end', () => resolve(Buffer.concat(chunks)));
        stream.on('error', reject);
    });
}


if (RENDER_EXTERNAL_URL) {
    const secret = createHash("sha256").update(TELEGRAM_WEBHOOK_SECRET).digest("hex");
    const expectedSecret = Buffer.from(secret);
    const webhookPath = "/telegram/webhook";

    const server = createServer(async (req, res) => {
        if (req.method === "GET" && req.url === "/health") {
            res.writeHead(200).end("OK");
            return;
        }
        if (req.method !== "POST" || req.url !== webhookPath) {
            res.writeHead(404).end();
            return;
        }

        const suppliedSecret = Buffer.from(req.headers["x-telegram-bot-api-secret-token"] || "");
        if (suppliedSecret.length !== expectedSecret.length || !timingSafeEqual(suppliedSecret, expectedSecret)) {
            res.writeHead(403).end();
            return;
        }

        try {
            let body = "";
            req.setEncoding("utf8");
            for await (const chunk of req) {
                body += chunk;
                if (body.length > 256_000) {
                    res.writeHead(413).end();
                    return;
                }
            }
            bot.processUpdate(JSON.parse(body));
            res.writeHead(200).end();
        } catch {
            res.writeHead(400).end();
        }
    });

    server.listen(Number(process.env.PORT || 10000), "0.0.0.0");
    try {
        await bot.setWebHook(new URL(webhookPath, RENDER_EXTERNAL_URL).href, {
            secret_token: secret,
            allowed_updates: ["message"],
        });
        console.log("Telegram webhook registered");
    } catch (error) {
        console.error("Telegram webhook registration failed:", error.code);
        process.exit(1);
    }
} else {
    bot.on("polling_error", error => console.error("Telegram polling error:", error.code));
    void bot.startPolling();
}
