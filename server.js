require("dotenv").config();
const express = require("express");
const path = require("path");
const fetch = require("node-fetch");
const cors = require("cors");

// Create Express app FIRST
const app = express();

// Load API keys
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

console.log("OpenRouter API Key:", OPENROUTER_API_KEY ? "Loaded" : "Missing");
console.log("Gemini API Key:", GEMINI_API_KEY ? "Loaded" : "Missing");

// Default to OpenRouter if available, otherwise Gemini
const USE_OPENROUTER = !!OPENROUTER_API_KEY;
const ACTIVE_API = USE_OPENROUTER ? "OpenRouter" : "Gemini";

console.log(`Active API: ${ACTIVE_API}`);

// Middleware - MUST come after app = express()
app.use(express.json());
app.use(cors());
app.use(express.static(__dirname));

// Simple in-memory storage
const chatHistories = new Map();

function getSessionId(req) {
  return req.headers["x-session-id"] || Date.now().toString();
}

// Available models - USING CORRECT IDs
const OPENROUTER_MODELS = {
  "nemotron-30b-free": "nvidia/nemotron-3-nano-30b-a3b:free",
  "molmo-8b-free": "allenai/molmo-2-8b:free",
  "qwen-80b-free": "qwen/qwen3-next-80b-a3b-instruct:free",
  "glm-4.5-free": "z-ai/glm-4.5-air:free",
  "gpt-oss-free": "openai/gpt-oss-120b:free",
  "claude-haiku": "anthropic/claude-haiku-4.5",
  "claude-opus": "anthropic/claude-opus-4.5",
  "gpt-4": "openai/gpt-5",
  "gpt-3.5": "openai/gpt-4o-mini"
};

const GEMINI_MODEL = "models/gemini-2.5-flash";

// Current model - using Nemotron 30B Free by default
const CURRENT_MODEL = "nemotron-30b-free";

// OpenRouter API call
async function callOpenRouterAPI(messages, model = CURRENT_MODEL) {
  // Get the actual model ID from OPENROUTER_MODELS
  const modelId = OPENROUTER_MODELS[model];
  
  if (!modelId) {
    throw new Error(`Model "${model}" not found in available models`);
  }
  
  console.log(`Using model ID: ${modelId} (from key: ${model})`);
  
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
      "HTTP-Referer": "http://localhost:3000",
      "X-Title": "AI Chat Assistant"
    },
    body: JSON.stringify({
      model: modelId,
      messages: messages,
      max_tokens: 1000,
      temperature: 0.7,
      stream: false
    })
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`OpenRouter API error: ${response.status} - ${error}`);
  }

  const data = await response.json();
  return data.choices[0].message.content;
}

// Gemini API call
async function callGeminiAPI(messages) {
  const contents = messages.map(msg => ({
    role: msg.role === "user" ? "user" : "model",
    parts: [{ text: msg.content }]
  }));

  const url = `https://generativelanguage.googleapis.com/v1beta/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 1000,
        topP: 0.8,
        topK: 40
      }
    })
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Gemini API error: ${response.status} - ${error}`);
  }

  const data = await response.json();
  return data.candidates[0].content.parts[0].text;
}

// Main chat endpoint
app.post("/chat", async (req, res) => {
  const sessionId = getSessionId(req);
  const userMessage = req.body.message;
  const selectedModel = req.body.model || CURRENT_MODEL;
  
  console.log(`Processing message with ${ACTIVE_API} (${selectedModel}):`, userMessage.substring(0, 50) + "...");
  
  if (!chatHistories.has(sessionId)) {
    chatHistories.set(sessionId, []);
  }
  const history = chatHistories.get(sessionId);
  
  history.push({ role: "user", content: userMessage });
  
  try {
    const messages = history.map(msg => ({
      role: msg.role === "assistant" ? "assistant" : "user",
      content: msg.content
    }));
    
    let reply;
    
    if (USE_OPENROUTER) {
      reply = await callOpenRouterAPI(messages, selectedModel);
    } else {
      reply = await callGeminiAPI(messages);
    }
    
    history.push({ role: "assistant", content: reply });
    
    if (history.length > 20) {
      history.splice(0, history.length - 20);
    }
    
    res.json({ 
      reply: reply,
      history: history,
      model: selectedModel,
      api: ACTIVE_API
    });
    
  } catch (err) {
    console.error("Error:", err.message);
    
    if (USE_OPENROUTER && GEMINI_API_KEY) {
      try {
        console.log("OpenRouter failed, trying Gemini...");
        const messages = history.slice(0, -1).map(msg => ({
          role: msg.role === "assistant" ? "assistant" : "user",
          content: msg.content
        }));
        
        const reply = await callGeminiAPI(messages);
        history[history.length - 1] = { role: "assistant", content: reply };
        
        res.json({ 
          reply: reply,
          history: history,
          model: GEMINI_MODEL,
          api: "Gemini (fallback)",
          warning: "OpenRouter failed, using Gemini"
        });
        return;
      } catch (fallbackError) {
        console.error("Fallback also failed:", fallbackError.message);
      }
    }
    
    res.status(500).json({ 
      reply: "Sorry, I encountered an error. Please try again.",
      error: err.message 
    });
  }
});

// Get available models
app.get("/models", async (req, res) => {
  if (!OPENROUTER_API_KEY) {
    return res.json({ 
      available: false, 
      message: "OpenRouter API key not configured",
      models: []
    });
  }
  
  try {
    const response = await fetch("https://openrouter.ai/api/v1/models", {
      headers: {
        "Authorization": `Bearer ${OPENROUTER_API_KEY}`
      }
    });
    
    if (response.ok) {
      const data = await response.json();
      res.json({ 
        available: true,
        models: data.data.map(model => ({
          id: model.id,
          name: model.name,
          description: model.description,
          context_length: model.context_length,
          pricing: model.pricing
        }))
      });
    } else {
      res.json({
        available: true,
        models: Object.entries(OPENROUTER_MODELS).map(([key, value]) => ({
          id: value,
          name: key,
          description: `Predefined ${key} model`
        }))
      });
    }
  } catch (error) {
    res.json({
      available: true,
      models: Object.entries(OPENROUTER_MODELS).map(([key, value]) => ({
        id: value,
        name: key,
        description: `Predefined ${key} model`
      }))
    });
  }
});

// Clear chat history
app.post("/clear-history", (req, res) => {
  const sessionId = getSessionId(req);
  const hadHistory = chatHistories.has(sessionId);
  const messageCount = hadHistory ? chatHistories.get(sessionId).length : 0;
  
  chatHistories.delete(sessionId);
  
  res.json({ 
    success: true, 
    message: `Cleared ${messageCount} messages`,
    deleted: messageCount 
  });
});

// Get chat history
app.get("/history", (req, res) => {
  const sessionId = getSessionId(req);
  const history = chatHistories.get(sessionId) || [];
  res.json({ 
    history: history,
    sessionId: sessionId,
    activeApi: ACTIVE_API,
    currentModel: CURRENT_MODEL
  });
});

// API info endpoint
app.get("/api-info", (req, res) => {
  res.json({
    active: ACTIVE_API,
    openRouterAvailable: !!OPENROUTER_API_KEY,
    geminiAvailable: !!GEMINI_API_KEY,
    currentModel: CURRENT_MODEL,
    availableModels: Object.keys(OPENROUTER_MODELS)
  });
});

// Serve frontend
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// Use Render's PORT or default to 3000
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🌐 Access at: http://localhost:${PORT}`);
  console.log(`🤖 Active API: ${ACTIVE_API}`);
  console.log(`📝 Current model: ${CURRENT_MODEL} (Nemotron 30B - FREE)`);
  console.log("🌐 Using OpenRouter with free Nemotron 30B model");
  console.log("✨ Features: Chat history, Clear chat, Multiple model support");
  console.log("\nAvailable models:");
  console.log("- nemotron-30b-free: Free Nemotron 30B");
  console.log("- molmo-8b-free: Free Molmo 8B");
  console.log("- qwen-80b-free: Free Qwen 80B");
  console.log("- glm-4.5-free: Free GLM 4.5 Air");
  console.log("- gpt-oss-free: Free GPT-OSS 120B");
  console.log("- claude-haiku: Claude Haiku 4.5 (paid)");
  console.log("- claude-opus: Claude Opus 4.5 (paid)");
});