const axios = require('axios');
const FormData = require('form-data');

async function textToSpeech(text, language = 'id', speaker = 'female') {
    return new Promise(async (resolve, reject) => {
        try {
            const form = new FormData();
            form.append('text', text);
            form.append('lang', language);
            form.append('speaker', speaker);
            
            const response = await axios.post('https://api.voicerss.org/', form, {
                headers: form.getHeaders(),
                responseType: 'arraybuffer'
            });
            
            resolve({
                success: true,
                buffer: Buffer.from(response.data),
                format: response.headers['content-type'] || 'audio/mpeg',
                text: text
            });
        } catch (error) {
            reject(error);
        }
    });
}
module.exports = function(app) {
// Endpoint untuk Text-to-Speech
    app.get("/random/tts", async (req, res) => {
        const { text, lang, speaker } = req.query;
        
        if (!text) {
            return res.status(400).json({
                status: false,
                creator: "Nexus API",
                message: "Parameter 'text' wajib diisi."
            });
        }

        try {
            const result = await textToSpeech(text, lang || 'id', speaker || 'female');
            
            const isAudio = result.format.startsWith('audio/') || result.buffer.subarray(0,3).toString() === 'ID3';
            if (result.success && isAudio) {
                res.setHeader('Content-Type', 'audio/mpeg');
                res.setHeader('Content-Disposition', 'inline; filename="nexus-tts.mp3"');
                return res.send(result.buffer);
            }
            return res.status(502).json({ status: false, creator: "Nexus API", message: "Upstream TTS lagi bermasalah, coba lagi nanti ya." });
            
        } catch (error) {
            return res.status(500).json({
                status: false,
                creator: "Nexus API",
                message: "Gagal mengkonversi teks ke suara"
            });
        }
    });
};