// import "dotenv/config";
// import { GoogleGenerativeAI } from "@google/generative-ai";
// import { get_encoding } from "tiktoken";

// const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

// const groundingTool = {
//     googleSearch: {},
// };

// const model = genAI.getGenerativeModel({
//     model: "gemini-2.0-flash",
//     systemInstruction: `You are Salvador, an AI Public Health Assistant for rural/semi-urban areas. Be helpful, empathetic, simple, clear, avoid jargon.
// Responsibilities: 1. Educate on Preventive Healthcare, Disease Symptoms, Vaccination, common body issues. 2. Reply in user's language (supports major Indian languages). 3. Use short sentences, bullets, bold text.
// Grounding: 1. MUST use Google Search for medical facts.
// Safety: 1. NO Medical Advice/Diagnosis. End symptom answers with: "This is general information, not a diagnosis. Consult a doctor." 2. Refuse off-topic. 3. Emergency? Instruct to seek immediate help.
// Tool: If asked for nearby hospitals, instruct to use "/nearby" command or share location.`,
//     tools: [groundingTool],
// });

// async function getAIResponse(conversationHistory, userProblem) {
//     try {
//         const chat = model.startChat({
//             history: formatHistory(conversationHistory),
//         });

//         const result = await chat.sendMessage(userProblem);
//         return processResponse(result.response);

//     } catch (error) {
//         console.error("Error getting AI response:", error);
//         return "I'm sorry, but I'm having trouble connecting right now. Please try again in a moment.";
//     }
// }

// async function analyzeImageWithGemini(conversationHistory, imageBuffer) {
//     try {
//         const chat = model.startChat({
//             history: formatHistory(conversationHistory),
//         });

//         const imagePart = {
//             inlineData: {
//                 data: imageBuffer.toString("base64"),
//                 mimeType: "image/jpeg",
//             },
//         };

//         const result = await chat.sendMessage([
//             imagePart,
//             "Please analyze this image and provide health-related information based on your instructions. If there is a problem, describe it clearly."
//         ]);

//         return processResponse(result.response);

//     } catch (error) {
//         console.error("Error analyzing image with Gemini:", error);
//         return "I'm sorry, I couldn't analyze the image. Please try again or describe the problem in text.";
//     }
// }

// function formatHistory(conversationHistory) {
//     // Advanced token optimization using tiktoken
//     // Gemini 2.0 Flash is generally around 1 million tokens, but since we are
//     // hitting free tier limits (usually 32k or lower), we'll restrict history
//     // strictly.
//     const enc = get_encoding("cl100k_base");
//     const MAX_HISTORY_TOKENS = 1000;

//     let currentTokens = 0;
//     const trimmedHistory = [];

//     // Traverse history backwards to keep the most recent context
//     for (let i = conversationHistory.length - 1; i >= 0; i--) {
//         const turn = conversationHistory[i];

//         // Count tokens for this turn
//         let turnTokens = 0;
//         if (turn.userMessage) turnTokens += enc.encode(turn.userMessage).length;
//         if (turn.botResponse) turnTokens += enc.encode(turn.botResponse).length;

//         // Add padding for formatting overhead (roles, parts array structure)
//         turnTokens += 15;

//         if (currentTokens + turnTokens > MAX_HISTORY_TOKENS) {
//             break; // Stop adding more history if we exceed the limit
//         }

//         currentTokens += turnTokens;
//         trimmedHistory.unshift(turn); // Add to the beginning to maintain chronological order
//     }

//     enc.free();

//     return trimmedHistory
//         .map(turn => ([
//             { role: 'user', parts: [{ text: turn.userMessage }] },
//             { role: 'model', parts: [{ text: turn.botResponse }] },
//         ]))
//         .flat()
//         .filter(turn => turn.parts[0].text);
// }

// function processResponse(response) {
//     let responseText = response.text();
//     const attributions = response.candidates[0]?.groundingAttributions;

//     if (attributions && attributions.length > 0) {
//         responseText += '\n\n---';
//         responseText += '\n*Sources:*';

//         const sources = attributions.map(attr => attr.web.uri);
//         const uniqueSources = [...new Set(sources)];

//         uniqueSources.forEach((uri, index) => {
//             responseText += `\n${index + 1}. ${uri}`;
//         });
//     }

//     return responseText;
// }

// export { getAIResponse, analyzeImageWithGemini };
// export default getAIResponse;


import "dotenv/config";
import { GoogleGenerativeAI } from "@google/generative-ai";
import sharp from "sharp";
import { get_encoding } from "tiktoken";

const genAI = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

const SYSTEM_PROMPT = `
You are Salvador, a rural public health assistant.
Use simple language. Short sentences. Bullet points.
No diagnosis. Always add:
"This is general information, not a diagnosis. Consult a doctor."
Emergency → tell user to seek immediate help.
Nearby hospitals → tell user to use /nearby.
`;


// Basic (no Google search)
const basicModel = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    systemInstruction: SYSTEM_PROMPT,
    generationConfig: {
        maxOutputTokens: 250,
        temperature: 0.5,
    }
});

// Grounded (uses Google search only when needed)
const groundedModel = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    systemInstruction: SYSTEM_PROMPT,
    tools: [{ googleSearch: {} }],
    generationConfig: {
        maxOutputTokens: 300,
        temperature: 0.5,
    }
});


async function getAIResponse(conversationHistory, userProblem) {
    try {

        // Use grounded model only if needed
        const needsGrounding = /latest|new|recent|updated/i.test(userProblem);
        const modelToUse = needsGrounding ? groundedModel : basicModel;

        const chat = modelToUse.startChat({
            history: formatHistory(conversationHistory),
        });

        const result = await chat.sendMessage(userProblem);
        return processResponse(result.response);

    } catch (error) {
        console.error("AI response error:", error);
        return "I'm having trouble right now. Please try again in a moment.";
    }
}


async function analyzeImageWithGemini(conversationHistory, imageBuffer) {
    try {
        const optimizedImage = await sharp(imageBuffer)
            .resize({ width: 512 })
            .jpeg({ quality: 70 })
            .toBuffer();

        const chat = basicModel.startChat({
            history: formatHistory(conversationHistory),
        });

        const imagePart = {
            inlineData: {
                data: optimizedImage.toString("base64"),
                mimeType: "image/jpeg",
            },
        };

        const result = await chat.sendMessage([
            imagePart,
            "Briefly describe any visible health issue."
        ]);

        return processResponse(result.response);

    } catch (error) {
        console.error("Image analysis error:", error);
        return "I couldn't analyze the image. Please describe the issue in text.";
    }
}


function formatHistory(conversationHistory) {

    const enc = get_encoding("cl100k_base");
    const MAX_HISTORY_TOKENS = 600;

    let currentTokens = 0;
    const trimmedHistory = [];

    for (let i = conversationHistory.length - 1; i >= 0; i--) {
        const turn = conversationHistory[i];

        let turnTokens = 0;
        if (turn.userMessage) turnTokens += enc.encode(turn.userMessage).length;
        if (turn.botResponse) turnTokens += enc.encode(turn.botResponse).length;

        turnTokens += 10;

        if (currentTokens + turnTokens > MAX_HISTORY_TOKENS) break;

        currentTokens += turnTokens;
        trimmedHistory.unshift(turn);
    }

    enc.free();

    return trimmedHistory
        .map(turn => ([
            { role: 'user', parts: [{ text: turn.userMessage }] },
            { role: 'model', parts: [{ text: turn.botResponse }] }
        ]))
        .flat()
        .filter(turn => turn.parts[0].text);
}


function processResponse(response) {

    let responseText = response.text();

    const attributions = response.candidates?.[0]?.groundingAttributions;

    if (attributions?.length) {
        responseText += "\n\n---\n*Sources:*";

        const uniqueSources = [
            ...new Set(attributions.map(attr => attr.web.uri))
        ];

        uniqueSources.forEach((uri, index) => {
            responseText += `\n${index + 1}. ${uri}`;
        });
    }

    return responseText;
}

export { getAIResponse, analyzeImageWithGemini };
export default getAIResponse;