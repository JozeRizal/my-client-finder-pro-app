/**
 * Background Service Worker
 * Acts as a bridge between the Dashboard and Google Maps
 */

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "triggerScrape") {
    const { keyword, location } = request.payload;
    const searchQuery = encodeURIComponent(`${keyword} ${location}`);
    const mapsUrl = `https://www.google.com/maps/search/${searchQuery}`;

    chrome.tabs.query({ url: "*://www.google.com/maps/*" }, (tabs) => {
      if (tabs.length > 0) {
        const targetTab = tabs[0];
        chrome.tabs.update(targetTab.id, { url: mapsUrl, active: true }, (tab) => {
          monitorTabAndScrape(targetTab.id, sendResponse);
        });
      } else {
        chrome.tabs.create({ url: mapsUrl, active: true }, (tab) => {
          monitorTabAndScrape(tab.id, sendResponse);
        });
      }
    });
    return true; 
  }
});

function monitorTabAndScrape(tabId, sendResponse) {
  let hasScraped = false;

  const listener = (updatedTabId, changeInfo, tab) => {
    if (updatedTabId === tabId && changeInfo.status === 'complete' && !hasScraped) {
      hasScraped = true;
      chrome.tabs.onUpdated.removeListener(listener);
      
      // Beri jeda sedikit lagi agar elemen dinamis Maps muncul
      setTimeout(() => {
        executeScrape(tabId, sendResponse);
      }, 3000);
    }
  };

  chrome.tabs.onUpdated.addListener(listener);

  // Fallback jika onUpdated tidak terpicu (misal tab sudah complete)
  setTimeout(() => {
    if (!hasScraped) {
      hasScraped = true;
      chrome.tabs.onUpdated.removeListener(listener);
      executeScrape(tabId, sendResponse);
    }
  }, 10000);
}

function executeScrape(tabId, sendResponse) {
  let attempts = 0;
  const maxAttempts = 5;

  const trySendMessage = () => {
    attempts++;
    chrome.tabs.sendMessage(tabId, { action: "scrape" }, (response) => {
      if (chrome.runtime.lastError) {
        if (attempts < maxAttempts) {
          setTimeout(trySendMessage, 2000);
        } else {
          sendResponse({ error: "Gagal berkomunikasi dengan Google Maps. Silakan refresh halaman Maps dan coba lagi." });
        }
        return;
      }

      if (response && response.data) {
        sendResponse(response);
      } else {
        sendResponse({ error: "Tidak ada data yang ditemukan. Pastikan hasil pencarian muncul di Google Maps." });
      }
    });
  };

  trySendMessage();
}
