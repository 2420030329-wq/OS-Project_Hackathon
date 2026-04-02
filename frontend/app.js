const API_URL = "http://localhost:8000";
let ws = null;
let currentUserId = null;
let currentUsername = null;
let activeContactId = null;
let activeContactPublicKey = null;

// Users Map { id: { username, public_key } }
let usersMap = {};

// --- Authentication --- //

async function register() {
    const usernameInput = document.getElementById('register-username').value;
    const passwordInput = document.getElementById('register-password').value;
    const alertDiv = document.getElementById('register-alert');
    
    if(!usernameInput || !passwordInput) {
        showError(alertDiv, "Please enter username and password.");
        return;
    }
    
    try {
        const { publicKey, privateKey } = await generateRSAKeyPair();
        
        const response = await fetch(`${API_URL}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: usernameInput,
                password: passwordInput,
                public_key: publicKey
            })
        });
        
        if (response.ok) {
            // Save private key for THIS user browser session
            localStorage.setItem(`privateKey_${usernameInput}`, privateKey);
            alert("Registration successful. Please login.");
            toggleView('login');
        } else {
            const data = await response.json();
            showError(alertDiv, data.detail || "Registration failed");
        }
    } catch (err) {
        console.error(err);
        showError(alertDiv, "Error generating keys or contacting server.");
    }
}

async function login() {
    const usernameInput = document.getElementById('login-username').value;
    const passwordInput = document.getElementById('login-password').value;
    const alertDiv = document.getElementById('login-alert');
    
    if(!usernameInput || !passwordInput) {
        showError(alertDiv, "Please enter username and password.");
        return;
    }
    
    try {
        const response = await fetch(`${API_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: usernameInput, password: passwordInput })
        });
        
        if (response.ok) {
            const data = await response.json();
            localStorage.setItem('token', data.access_token);
            localStorage.setItem('user_id', data.user_id);
            localStorage.setItem('username', data.username);
            
            // Check if we have the private key
            if (!localStorage.getItem(`privateKey_${data.username}`)) {
                alert("WARNING: No private key found in storage. You will not be able to decrypt messages!");
            }
            window.location.href = '/chat';
        } else {
            const data = await response.json();
            showError(alertDiv, data.detail || "Login failed");
        }
    } catch (err) {
        showError(alertDiv, "Error contacting server.");
    }
}

function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user_id');
    localStorage.removeItem('username');
    if (ws) ws.close();
    window.location.href = '/';
}

function showError(el, msg) {
    el.innerText = msg;
    el.style.display = 'block';
}

// --- Chat Initialization --- //

async function initChat() {
    currentUserId = parseInt(localStorage.getItem('user_id'));
    currentUsername = localStorage.getItem('username');
    
    await fetchUsers();
    connectWebSocket();
}

async function fetchUsers() {
    try {
        const res = await fetch(`${API_URL}/users`);
        const users = await res.json();
        
        const usersList = document.getElementById('users-list');
        usersList.innerHTML = '';
        
        users.forEach(u => {
            usersMap[u.id] = u;
            if (u.id !== currentUserId) {
                const div = document.createElement('div');
                div.className = 'user-item';
                div.innerText = u.username;
                div.onclick = () => selectContact(u.id, div);
                usersList.appendChild(div);
            }
        });
    } catch (e) {
        console.error("Failed to fetch users");
    }
}

function connectWebSocket() {
    const token = localStorage.getItem('token');
    ws = new WebSocket(`ws://${window.location.host}/ws?token=${token}`);
    
    ws.onmessage = async (event) => {
        const data = JSON.parse(event.data);
        // data: id, sender_id, receiver_id, encrypted_message, encrypted_aes_key, timestamp
        
        // Only append to screen if the message involves the active contact
        if ((data.sender_id === activeContactId && data.receiver_id === currentUserId) ||
            (data.sender_id === currentUserId && data.receiver_id === activeContactId)) {
            await displayMessage(data);
        }
    };
    
    ws.onclose = () => {
        console.log("WebSocket connection closed");
    };
}

async function selectContact(contactId, element) {
    // UI Highlight
    document.querySelectorAll('.user-item').forEach(el => el.classList.remove('active'));
    element.classList.add('active');
    
    activeContactId = contactId;
    activeContactPublicKey = usersMap[contactId].public_key;
    
    document.getElementById('chat-header').innerText = `Chatting with ${usersMap[contactId].username}`;
    document.getElementById('chat-input-area').style.display = 'flex';
    document.getElementById('messages').innerHTML = '';
    
    await fetchHistory(contactId);
}

async function fetchHistory(contactId) {
    const token = localStorage.getItem('token');
    const res = await fetch(`${API_URL}/messages/${contactId}?token=${token}`);
    if(res.ok) {
        const messages = await res.json();
        for (const m of messages) {
            await displayMessage(m);
        }
    }
}

// --- Blockchain Verification --- //

async function verifyUserPublicKeyViaBlockchain(userId, username, expectedPublicKey) {
    try {
        const response = await fetch(`${API_URL}/blockchain`);
        const data = await response.json();
        const chain = data.chain;
        
        // 1. Verify chain integrity locally (hash linking)
        // (Skipping full PoW check for speed, but verifying hash pointers)
        for(let i = 1; i < chain.length; i++) {
            const block = chain[i];
            const prev = chain[i-1];
            if (block.previous_hash !== prev.hash) {
                console.error("BLOCKCHAIN CORRUPTED: Hash mismatch");
                return false;
            }
        }
        
        // 2. Find the user's registration block
        const userBlock = chain.find(b => b.data && b.data.username === username && b.data.user_id === userId);
        
        if (!userBlock) {
            console.error("BLOCKCHAIN ERROR: User not found in ledger");
            return false;
        }
        
        if (userBlock.data.public_key !== expectedPublicKey) {
            console.error("SECURITY ALERT: DB Public Key does not match Blockchain Ledger!");
            return false;
        }
        
        console.log(`%c Blockchain Verified: ${username}'s Identity is Secure`, 'color: #03dac6; font-weight: bold;');
        return true;
    } catch (e) {
        console.error("Blockchain verification failed", e);
        return false;
    }
}

// --- E2EE Messaging --- //

async function sendMessage() {
    const input = document.getElementById('message-input');
    const msgText = input.value.trim();
    if (!msgText || !activeContactId) return;
    
    input.value = '';
    
    try {
        const contact = usersMap[activeContactId];
        
        // --- BREAKING: BLOCKCHAIN PRIVACY CHECK ---
        const isVerified = await verifyUserPublicKeyViaBlockchain(activeContactId, contact.username, activeContactPublicKey);
        if (!isVerified) {
            alert("SECURITY CRITICAL: The recipient's identity could not be verified via the blockchain. Aborting message for your privacy.");
            return;
        }

        // 1. Generate random AES key
        const aesKey = await generateAESKey();
        const exportedAES = await window.crypto.subtle.exportKey("raw", aesKey);
        
        // 2. Encrypt message with AES
        const encryptedMessage = await encryptAES(aesKey, msgText);
        
        // 3. Encrypt AES key for RECEIVER
        const encryptedAESForReceiver = await encryptRSA(activeContactPublicKey, exportedAES);
        
        // 4. Encrypt AES key for SENDER (ourselves) so we can see history!
        const myPublicKey = await getMyPublicKeyFromServer(); 
        const encryptedAESForSender = await encryptRSA(myPublicKey, exportedAES);
        
        // We pack both. In a production app, we might send an array of recipient keys.
        // For this demo, we'll store them as a JSON string in the 'encrypted_aes_key' field.
        // Format: { "receiver": "...", "sender": "..." }
        const aesKeysPayload = JSON.stringify({
            [activeContactId]: encryptedAESForReceiver,
            [currentUserId]: encryptedAESForSender
        });
        
        const payload = {
            receiver_id: activeContactId,
            encrypted_message: encryptedMessage,
            encrypted_aes_key: aesKeysPayload
        };
        
        ws.send(JSON.stringify(payload));
    } catch(err) {
        console.error("Encryption Failed:", err);
        alert("Encryption failed.");
    }
}

async function getMyPublicKeyFromServer() {
    // We already have it in usersMap from fetchUsers
    return usersMap[currentUserId].public_key;
}

function handleKeyPress(e) {
    if (e.key === 'Enter') {
        sendMessage();
    }
}

async function displayMessage(m) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${m.sender_id === currentUserId ? 'sent' : 'received'}`;
    
    let plainText = "";
    
    try {
        const privateKeyBase64 = localStorage.getItem(`privateKey_${currentUsername}`);
        if(!privateKeyBase64) throw new Error("No private key");
        
        // Try to parse the multi-recipient AES key format
        let targetEncryptedAES = "";
        try {
            const keys = JSON.parse(m.encrypted_aes_key);
            targetEncryptedAES = keys[currentUserId];
        } catch(e) {
            // Fallback for old messages that weren't JSON
            targetEncryptedAES = m.encrypted_aes_key;
        }
        
        if (!targetEncryptedAES) throw new Error("No key for currently logged in user");

        // Decrypt AES key with our RSA private key
        const rawAESBuffer = await decryptRSA(privateKeyBase64, targetEncryptedAES);
        
        // Import raw AES key
        const aesKey = await window.crypto.subtle.importKey(
            "raw",
            rawAESBuffer,
            "AES-GCM",
            true,
            ["decrypt"]
        );
        
        // Decrypt Message
        plainText = await decryptAES(aesKey, m.encrypted_message);
    } catch(e) {
        console.error("Decryption failed:", e);
        plainText = "[Decryption Failed - Missing or Invalid Key]";
    }
    
    msgDiv.innerText = plainText;
    const messagesContainer = document.getElementById('messages');
    messagesContainer.appendChild(msgDiv);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}
