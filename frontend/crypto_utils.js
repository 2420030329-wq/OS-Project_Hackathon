// Convert ArrayBuffer to Base64 String
function bufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
}

// Convert Base64 String to ArrayBuffer
function base64ToBuffer(base64) {
    const binary_string = window.atob(base64);
    const len = binary_string.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binary_string.charCodeAt(i);
    }
    return bytes.buffer;
}

// --- RSA (for Key Exchange) ---
async function generateRSAKeyPair() {
    const keyPair = await window.crypto.subtle.generateKey(
        {
            name: "RSA-OAEP",
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: "SHA-256",
        },
        true,
        ["encrypt", "decrypt"]
    );
    
    // Export public key to base64 (SPKI)
    const publicKeyBuffer = await window.crypto.subtle.exportKey("spki", keyPair.publicKey);
    const publicKeyBase64 = bufferToBase64(publicKeyBuffer);
    
    // Export private key to base64 (PKCS8)
    const privateKeyBuffer = await window.crypto.subtle.exportKey("pkcs8", keyPair.privateKey);
    const privateKeyBase64 = bufferToBase64(privateKeyBuffer);
    
    return { publicKey: publicKeyBase64, privateKey: privateKeyBase64 };
}

async function importPublicKey(pemString) {
    const binaryDer = base64ToBuffer(pemString);
    return await window.crypto.subtle.importKey(
        "spki",
        binaryDer,
        { name: "RSA-OAEP", hash: "SHA-256" },
        true,
        ["encrypt"]
    );
}

async function importPrivateKey(pemString) {
    const binaryDer = base64ToBuffer(pemString);
    return await window.crypto.subtle.importKey(
        "pkcs8",
        binaryDer,
        { name: "RSA-OAEP", hash: "SHA-256" },
        true,
        ["decrypt"]
    );
}

async function encryptRSA(publicKeyBase64, dataBuffer) {
    const publicKey = await importPublicKey(publicKeyBase64);
    const encrypted = await window.crypto.subtle.encrypt(
        { name: "RSA-OAEP" },
        publicKey,
        dataBuffer
    );
    return bufferToBase64(encrypted);
}

async function decryptRSA(privateKeyBase64, encryptedBase64) {
    const privateKey = await importPrivateKey(privateKeyBase64);
    const encryptedBuffer = base64ToBuffer(encryptedBase64);
    const decrypted = await window.crypto.subtle.decrypt(
        { name: "RSA-OAEP" },
        privateKey,
        encryptedBuffer
    );
    return decrypted; // ArrayBuffer
}


// --- AES (for Message Encryption) ---
async function generateAESKey() {
    return await window.crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
    );
}

async function encryptAES(aesKey, textString) {
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(textString);
    
    const ciphertext = await window.crypto.subtle.encrypt(
        { name: "AES-GCM", iv: iv },
        aesKey,
        encoded
    );
    
    // We need to return both IV and Ciphertext. Let's concatenate them.
    const combined = new Uint8Array(iv.length + ciphertext.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(ciphertext), iv.length);
    
    return bufferToBase64(combined.buffer);
}

async function decryptAES(aesKey, encryptedBase64) {
    const combined = new Uint8Array(base64ToBuffer(encryptedBase64));
    const iv = combined.slice(0, 12);
    const ciphertext = combined.slice(12);
    
    try {
        const decrypted = await window.crypto.subtle.decrypt(
            { name: "AES-GCM", iv: iv },
            aesKey,
            ciphertext
        );
        return new TextDecoder().decode(decrypted);
    } catch(e) {
        return "[Decryption Failed]";
    }
}
