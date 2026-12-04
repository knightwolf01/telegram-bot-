import "dotenv/config";
import sharp from "sharp";

const systemPrompt = `You are Salvador, a rural public health assistant.
Reply in the user's language with short, simple sentences. Provide general health
education and avoid diagnosis, prescriptions, or treatment instructions.
For symptoms or photos, explain the limits of remote assessment and suggest
consulting a clinician. For emergencies, advise seeking immediate local help.
For nearby hospitals, point to /nearby. Do not invent sources or claim you
checked current guidance. Defer time-sensitive guidance to local health authorities.`;

async function sarvamRequest(path, body, headers = {}) {
    const response = await fetch(`https://api.sarvam.ai${path}`, {
        method: "POST",
        headers: { "api-subscription-key": process.env.SARVAM_API_KEY, ...headers },
        body,
        signal: AbortSignal.timeout(45_000),
    });

    if (!response.ok) throw new Error(`Sarvam ${path} returned HTTP ${response.status}`);
    return response.json();
}

export async function getAIResponse(history, content) {
    const messages = [{ role: "system", content: systemPrompt }];
    for (const turn of history.slice(-8)) {
        if (turn.userMessage && turn.botResponse) {
            messages.push({ role: "user", content: turn.userMessage });
            messages.push({ role: "assistant", content: turn.botResponse });
        }
    }
    messages.push({ role: "user", content });

    const result = await sarvamRequest("/v2/chat/completions", JSON.stringify({
        model: "gemma4",
        messages,
        max_tokens: 400,
    }), { "Content-Type": "application/json" });

    const reply = result.choices?.[0]?.message?.content?.trim();
    if (!reply) throw new Error("Sarvam returned an empty reply");
    return reply;
}

export async function analyzeImage(history, image, caption) {
    const jpeg = await sharp(image).resize({ width: 768, height: 768, fit: "inside", withoutEnlargement: true }).jpeg().toBuffer();
    return getAIResponse(history, [
        { type: "text", text: caption || "Describe visible features and provide general health information." },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } },
    ]);
}

export async function transcribeVoice(audio) {
    const form = new FormData();
    form.append("file", new Blob([audio], { type: "audio/ogg" }), "voice.ogg");
    form.append("model", "saaras:v3");
    form.append("mode", "transcribe");
    const result = await sarvamRequest("/speech-to-text", form);
    return result.transcript?.trim();
}
