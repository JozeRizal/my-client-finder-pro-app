/**
 * Popup Logic for Client Finder Pro
 */

document.addEventListener('DOMContentLoaded', () => {
    loadLeads();

    document.getElementById('startScrape').addEventListener('click', async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        
        if (!tab.url || !tab.url.includes("google.com/maps")) {
            alert("Silakan buka Google Maps terlebih dahulu!");
            return;
        }

        chrome.tabs.sendMessage(tab.id, { action: "scrape" }, (response) => {
            if (response && response.data) {
                saveLeads(response.data);
                renderLeads(response.data);
            }
        });
    });

    document.getElementById('syncDashboard').addEventListener('click', () => {
        chrome.storage.local.get(['leads'], (result) => {
            const leads = result.leads || [];
            if (leads.length === 0) {
                alert("Belum ada data untuk dikirim!");
                return;
            }

            // Ganti URL ini dengan URL App Anda yang ada di bar alamat browser
            const appUrl = window.location.origin.includes('localhost') 
                ? "http://localhost:3000" 
                : "https://ais-dev-gd353kaquep55oqmvxcqhd-29163656364.asia-southeast1.run.app";

            // Buka Dashboard dan kirim data via URL (atau kita bisa gunakan postMessage jika tab sudah terbuka)
            // Cara termudah: Buka tab baru dan biarkan Dashboard membaca dari storage jika memungkinkan, 
            // tapi karena beda domain, kita gunakan cara "Message Passing"
            
            const newTab = window.open(appUrl, '_blank');
            
            // Tunggu Dashboard loading lalu kirim data
            setTimeout(() => {
                newTab.postMessage({ action: "importLeads", data: leads }, "*");
                alert("Data sedang dikirim ke Dashboard...");
            }, 3000);
        });
    });
});

function saveLeads(newLeads) {
    chrome.storage.local.get(['leads'], (result) => {
        const existingLeads = result.leads || [];
        const combined = [...newLeads, ...existingLeads];
        const unique = combined.filter((v, i, a) => a.findIndex(t => (t.name === v.name)) === i);
        chrome.storage.local.set({ leads: unique });
    });
}

function loadLeads() {
    chrome.storage.local.get(['leads'], (result) => {
        if (result.leads) {
            renderLeads(result.leads);
        }
    });
}

function renderLeads(leads) {
    const body = document.getElementById('leadsBody');
    const count = document.getElementById('leadCount');
    body.innerHTML = '';
    count.innerText = `${leads.length} Leads`;

    leads.forEach(lead => {
        const row = document.createElement('tr');
        
        const ratingBadge = lead.rating < 4.0 
            ? '<span class="badge badge-red">LOW</span>' 
            : '<span class="badge" style="background:#dcfce7;color:#16a34a">GOOD</span>';
            
        const webBadge = lead.website === "None" 
            ? '<span class="badge badge-yellow">NO WEB</span>' 
            : '<span class="badge" style="background:#dbeafe;color:#2563eb">WEB</span>';

        row.innerHTML = `
            <td>${lead.name}</td>
            <td>${lead.rating} ${ratingBadge}</td>
            <td>${webBadge}</td>
        `;
        body.appendChild(row);
    });
}
