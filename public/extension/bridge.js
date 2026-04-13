/**
 * Bridge Script
 * Injected into the Dashboard page to allow it to talk to the extension
 */

window.addEventListener("message", (event) => {
  // Only accept messages from the window itself
  if (event.source !== window) return;

  if (event.data.type === "FROM_PAGE_SCRAPE") {
    chrome.runtime.sendMessage({ 
      action: "triggerScrape", 
      payload: { 
        keyword: event.data.keyword, 
        location: event.data.location 
      } 
    }, (response) => {
      // Send response back to the page
      window.postMessage({ 
        type: "FROM_EXTENSION_RESULTS", 
        data: response ? response.data : null, 
        error: response ? response.error : "Extension response error" 
      }, "*");
    });
  }
});

// Notify the page that the extension is ready
window.postMessage({ type: "EXTENSION_READY" }, "*");
