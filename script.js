const sendBtn = document.getElementById("sendBtn");
const userInput = document.getElementById("userInput");
const chatHistory = document.getElementById("chatHistory");
const clearBtn = document.getElementById("clearBtn");
const toggleStream = document.getElementById("toggleStream");
const typingIndicator = document.getElementById("typingIndicator");
const messageCount = document.getElementById("messageCount");

let isStreaming = true;
let isTyping = false;
let sessionId = Date.now().toString();

// Update message count
function updateMessageCount() {
  const messages = chatHistory.querySelectorAll(".message");
  const count = messages.length;
  messageCount.innerHTML = '<i class="fas fa-comment"></i> Messages: ' + count;
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// Add message to UI
function addMessage(role, text) {
  const messageDiv = document.createElement("div");
  messageDiv.className = "message " + role;
  
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const avatarIcon = role === "user" ? "fas fa-user" : "fas fa-robot";
  
  messageDiv.innerHTML = `
    <div class="message-avatar">
      <i class="${avatarIcon}"></i>
    </div>
    <div class="message-content">
      <div class="message-bubble">
        <div class="message-text">${escapeHtml(text)}</div>
      </div>
      <div class="message-time">${time}</div>
    </div>
  `;
  
  messageDiv.style.animation = "messageAppear 0.3s ease-out";
  chatHistory.appendChild(messageDiv);
  chatHistory.scrollTop = chatHistory.scrollHeight;
  updateMessageCount();
}

// Auto-resize textarea
function autoResizeTextarea() {
  userInput.style.height = "auto";
  userInput.style.height = Math.min(userInput.scrollHeight, 200) + "px";
}

// Send message
async function sendMessage() {
  const text = userInput.value.trim();
  if (!text || isTyping) return;
  
  // Add user message
  addMessage("user", text);
  userInput.value = "";
  autoResizeTextarea();
  isTyping = true;
  
  // Disable button and show typing
  sendBtn.disabled = true;
  typingIndicator.classList.add("visible");
  
  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": sessionId
      },
      body: JSON.stringify({ 
        message: text,
        model: "nemotron-30b-free"  // Using Nemotron 30B Free
      })  // ← THIS WAS MISSING: closing parenthesis and comma
    });  // ← AND THIS: closing brace for fetch options
    
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    
    const data = await response.json();
    addMessage("ai", data.reply);
    
  } catch (error) {
    console.error("Error:", error);
    addMessage("ai", "Sorry, I encountered an error. Please try again.");
  } finally {
    isTyping = false;
    sendBtn.disabled = false;
    typingIndicator.classList.remove("visible");
  }
}

// Clear chat
async function clearChat() {
  if (!confirm("Are you sure you want to clear the chat history?")) return;
  
  try {
    const response = await fetch("/clear-history", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-session-id": sessionId
      }
    });
    
    if (response.ok) {
      chatHistory.innerHTML = `
        <div class="welcome-message">
          <div class="message ai">
            <div class="message-avatar">
              <i class="fas fa-robot"></i>
            </div>
            <div class="message-content">
              <div class="message-text">
  Hello! I'm your AI assistant powered by Nemotron 30B (Free). How can I help you today?
</div>
              <div class="message-time">Just now</div>
            </div>
          </div>
        </div>
      `;
      updateMessageCount();
    }
  } catch (error) {
    console.error("Failed to clear history:", error);
    alert("Failed to clear chat history. Please try again.");
  }
}

// Toggle streaming
function toggleStreaming() {
  isStreaming = !isStreaming;
  const toggleBtn = toggleStream;
  const statusText = toggleBtn.querySelector("span");
  
  if (isStreaming) {
    toggleBtn.style.background = "#10b981";
    toggleBtn.innerHTML = '<i class="fas fa-bolt"></i> <span>Streaming: ON</span>';
  } else {
    toggleBtn.style.background = "#ef4444";
    toggleBtn.innerHTML = '<i class="fas fa-bolt"></i> <span>Streaming: OFF</span>';
  }
}

// Event listeners
sendBtn.addEventListener("click", sendMessage);

userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

clearBtn.addEventListener("click", clearChat);
toggleStream.addEventListener("click", toggleStreaming);
userInput.addEventListener("input", autoResizeTextarea);

// Initial focus
setTimeout(() => {
  userInput.focus();
}, 500);

// Initial message count
updateMessageCount();