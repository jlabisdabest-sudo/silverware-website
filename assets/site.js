async function login() {
    const keyInput = document.getElementById('keyInput').value;
    const errorMsg = document.getElementById('error-msg');
    
    // Hide previous screens
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('lifetime-screen').classList.add('hidden');
    document.getElementById('24h-screen').classList.add('hidden');

    try {
        // Get HWID (Simple example, usually you'd get this from your launcher or use a simple ID)
        const hwid = "DESKTOP-" + Math.random().toString(36).substr(2, 9); 

        const response = await fetch('/validate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: keyInput, hwid: hwid })
        });

        const data = await response.json();

        if (data.valid) {
            if (data.type === 'lifetime') {
                // Show Lifetime Screen
                document.getElementById('lifetime-screen').classList.remove('hidden');
            } else if (data.type === '24h') {
                // Show 24h Screen
                document.getElementById('24h-screen').classList.remove('hidden');
                startCountdown(data.expiresAt);
            }
        } else {
            errorMsg.innerText = data.error || "Invalid Key";
            errorMsg.style.display = 'block';
            document.getElementById('login-screen').classList.remove('hidden');
        }
    } catch (e) {
        alert("Connection Error");
        document.getElementById('login-screen').classList.remove('hidden');
    }
}

function startCountdown(expiresAt) {
    const timerElement = document.getElementById('countdown');
    
    const interval = setInterval(() => {
        const now = Date.now();
        const distance = expiresAt - now;

        if (distance < 0) {
            clearInterval(interval);
            timerElement.innerText = "EXPIRED";
            location.reload(); // Reload to go back to login
            return;
        }

        const hours = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((distance % (1000 * 60)) / 1000);

        timerElement.innerText = `${hours}h ${minutes}m ${seconds}s`;
    }, 1000);
}
