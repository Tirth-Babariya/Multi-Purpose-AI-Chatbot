document.getElementById("send-btn").addEventListener("click", sendMessage);
document.getElementById("user-input").addEventListener("keypress", function(event) {
    if (event.key === "Enter") {
        sendMessage();
    }
});

const greetings = [
  "Hello! How can I help you today?",
  "Hi there! What can I do for you?",
  "Hey! Ready to assist you."
];

// On first message or page load
addMessage(greetings[Math.floor(Math.random() * greetings.length)], "bot-message");

async function sendMessage() {
    const inputField = document.getElementById("user-input");
    const message = inputField.value.trim();
    if (message === "") return;

    addMessage(message, "user-message");
    inputField.value = "";

    const botMessage = addMessage("...", "bot-message");

    // Start timing
    const startTime = performance.now();
    let firstChunkTime = null;

    const response = await fetch("http://127.0.0.1:8000/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: message })
    });

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = "";

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        // Record first word timing
        if (!firstChunkTime) {
            firstChunkTime = performance.now();
            console.log(`⚡ First word time: ${((firstChunkTime - startTime) / 1000).toFixed(3)} seconds`);
        }

        const chunk = decoder.decode(value);
        const lines = chunk.split("\n");

        for (let line of lines) {
            if (line.startsWith("data: ")) {
                const word = line.replace("data: ", "").trim();
                if (word === "[DONE]") {
                    // End timing when stream finishes
                    const endTime = performance.now();
                    console.log(`✅ Total stream time: ${((endTime - startTime) / 1000).toFixed(3)} seconds`);
                    return;
                }

                // Handle bullet points formatting
                if (word.startsWith("-")) {
                    fullText += `\n${word}`;
                } else {
                    fullText += (fullText ? " " : "") + word;
                }

                // Replace with formatted HTML
                botMessage.innerHTML = fullText
                  .trim()
                  .replace(/\n-/g, "<br>•");

                // ✅ Smooth auto-scroll while streaming
                const chatBox = document.getElementById("chat-box");
                chatBox.scrollTo({
                    top: chatBox.scrollHeight,
                    behavior: "smooth"
                });
            }
        }
    }
}

function addMessage(text, className) {
    const chatBox = document.getElementById("chat-box");
    const messageElement = document.createElement("div");
    messageElement.classList.add("message", className);
    messageElement.innerHTML = text; // ✅ use innerHTML for bullets
    chatBox.appendChild(messageElement);

    // ✅ Smooth scroll to bottom when a new message arrives
    chatBox.scrollTo({
        top: chatBox.scrollHeight,
        behavior: "smooth"
    });

    return messageElement;
}
