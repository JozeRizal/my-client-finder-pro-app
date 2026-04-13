/**
 * Content Script for Google Maps Scraping
 * This script runs on Google Maps pages to extract business data.
 */

function scrapeLeads() {
  const leads = [];
  // Selector yang sangat luas untuk menangkap semua kemungkinan item hasil
  const items = document.querySelectorAll('div[role="article"], .nv2Ybe, .THL6V, .VkpSyc, .Ua940e, .fontHeadlineSmall');

  items.forEach((item) => {
    try {
      // Mencari nama dengan berbagai kemungkinan selector
      let name = "";
      const nameEl = item.querySelector('.qBF1Pd, .fontHeadlineSmall, .header-title, .lS3h9d, .OSrE9b');
      if (nameEl) {
        name = nameEl.innerText;
      } else {
        // Fallback ke aria-label pada item itu sendiri
        const label = item.getAttribute('aria-label');
        if (label) name = label;
      }
      
      if (!name || name.length < 2) return;
      if (leads.some(l => l.name === name)) return;

      // 1. Ambil Rating
      let rating = 0;
      const fullLabel = item.getAttribute('aria-label') || "";
      const allText = item.innerText;
      const ratingMatch = (fullLabel + " " + allText).match(/([3-5][,.][0-9])\s?\(/);
      if (ratingMatch) {
        rating = parseFloat(ratingMatch[1].replace(',', '.'));
      } else {
        const starEl = item.querySelector('span[aria-label*="bintang"], span[aria-label*="stars"], .MW4T7d');
        if (starEl) {
          const sMatch = (starEl.getAttribute('aria-label') || starEl.innerText).match(/([0-5][,.][0-9])/);
          if (sMatch) rating = parseFloat(sMatch[1].replace(',', '.'));
        }
      }

      // 2. Ambil Website
      let website = "None";
      const links = item.querySelectorAll('a');
      
      // Daftar kata kunci domain yang dilarang (sosmed/chat/internal)
      const forbiddenKeywords = [
        'facebook', 'fb.com', 'instagram', 'ig.me', 
        'wa.me', 'whatsapp', 'twitter', 't.co', 
        'linkedin', 'youtube', 'tiktok', 'pinterest',
        'google.com', 'google.co.id', 'javascript:', 'mailto:', 'maps.app.goo.gl'
      ];

      for (let a of links) {
        const href = (a.href || "").toLowerCase();
        const label = (a.getAttribute('aria-label') || "").toLowerCase();
        const text = (a.innerText || "").toLowerCase();
        
        // Cek apakah link mengandung kata kunci terlarang
        const isForbidden = forbiddenKeywords.some(keyword => href.includes(keyword));
        
        // Hanya proses jika link valid (http) dan tidak dilarang
        if (!isForbidden && href.startsWith('http')) {
          // Prioritas 1: Link yang secara eksplisit dilabeli sebagai website/situs
          if (
            label.includes('situs') || label.includes('website') || label.includes('visit') ||
            text.includes('website') || text.includes('situs')
          ) {
            website = a.href;
            break; 
          }
          
          // Prioritas 2: Link yang terlihat seperti domain bisnis (cukup panjang dan bukan internal google)
          if (website === "None" && href.length > 12) {
            website = a.href;
          }
        }
      }

      // 3. Ambil Nomor HP (Logika Ultra-Aggressive)
      let phone = "N/A";
      
      const isPhone = (str) => {
        if (!str) return false;
        const clean = str.replace(/[^\d+]/g, '');
        // Minimal 8 digit, maksimal 16 digit.
        return clean.length >= 8 && clean.length <= 16;
      };

      // Kumpulkan semua teks dari berbagai atribut, konten, dan link
      const searchTargets = [
        item.innerText,
        item.getAttribute('aria-label'),
        // Ambil semua aria-label dari elemen anak
        ...Array.from(item.querySelectorAll('[aria-label]')).map(el => el.getAttribute('aria-label')),
        // Ambil semua href dari link telepon
        ...Array.from(item.querySelectorAll('a[href^="tel:"]')).map(el => el.href.replace('tel:', '')),
        // Ambil semua href dari link WhatsApp (Seringkali ini satu-satunya sumber no HP)
        ...Array.from(item.querySelectorAll('a[href*="wa.me"], a[href*="whatsapp.com"]')).map(el => el.href),
        // Ambil teks dari kelas-kelas umum Google Maps
        ...Array.from(item.querySelectorAll('.Us79be, .W4Efsd, .fontBodyMedium, .lS3h9d, .AJ79rd')).map(el => el.innerText)
      ].filter(Boolean);

      // Regex yang sangat luas untuk menangkap berbagai format nomor
      const phoneRegex = /(\+62|62|08|021|031|022|024|0341|061|0274|0431|0411|\(0\d{2,4}\))[\s\-\.]?\d{2,5}[\s\-\.]?\d{2,5}[\s\-\.]?\d{2,5}/g;
      
      let foundNumbers = [];

      searchTargets.forEach(target => {
        // 1. Cek pola HP/Telepon standar
        const matches = target.match(phoneRegex);
        if (matches) foundNumbers.push(...matches);
        
        // 2. Cek pola angka mentah (9-13 digit berurutan)
        const rawMatches = target.match(/\d{9,13}/g);
        if (rawMatches) foundNumbers.push(...rawMatches);

        // 3. Cek pola angka dengan pemisah umum
        const genericMatches = target.match(/(\+?\d[\d\s\-\(\)]{8,18}\d)/g);
        if (genericMatches) foundNumbers.push(...genericMatches);
      });

      if (foundNumbers.length > 0) {
        // Bersihkan, validasi, dan normalisasi
        const validNumbers = foundNumbers
          .map(n => n.trim())
          .filter(isPhone)
          // Filter angka yang kemungkinan besar bukan No HP (seperti koordinat atau rating)
          .filter(n => {
            const digitsOnly = n.replace(/[^\d]/g, '');
            // Jika diawali 4 atau 5 dan pendek, kemungkinan rating (misal 4.9)
            if ((n.startsWith('4') || n.startsWith('5')) && digitsOnly.length < 5) return false;
            return true;
          });

        if (validNumbers.length > 0) {
          // Ambil yang paling panjang dan bersihkan dari karakter non-digit kecuali +
          const best = validNumbers.reduce((a, b) => 
            a.replace(/[^\d]/g, '').length > b.replace(/[^\d]/g, '').length ? a : b
          );
          phone = best.replace(/[^\d+]/g, '');
        }
      }

      if (phone !== "N/A") {
        phone = phone.replace(/[^0-9+]/g, '');
        if (phone.startsWith('0')) phone = '62' + phone.substring(1);
        if (phone.startsWith('+')) phone = phone.substring(1);
      }

      // 4. Ambil Cuplikan Ulasan
      const reviews = [];
      const reviewTextEls = item.querySelectorAll('.wiI7pt, .comment-text, .YyoM9d'); 
      reviewTextEls.forEach(textEl => {
        if (textEl && textEl.innerText.length > 10) {
          const reviewText = textEl.innerText;
          if (!reviews.includes(reviewText)) reviews.push(reviewText);
        }
      });

      const link = item.querySelector('a.hfpxzc, a[href*="/maps/place/"]')?.href || "";

      leads.push({
        id: Math.random().toString(36).substr(2, 9),
        name,
        rating: isNaN(rating) ? 0 : rating,
        phone,
        website,
        link,
        reviews,
        timestamp: new Date().toISOString()
      });
    } catch (e) {
      console.error("Error scraping item:", e);
    }
  });

  return leads;
}

// Listen for messages from the popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "scrape") {
    const findScrollableContainer = () => {
      const feed = document.querySelector('div[role="feed"]');
      if (feed) return feed;

      const containers = document.querySelectorAll('div');
      for (let div of containers) {
        const style = window.getComputedStyle(div);
        if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && div.scrollHeight > div.clientHeight) {
          if (div.querySelectorAll('div[role="article"]').length > 0) return div;
        }
      }
      return document.querySelector('.m67pY') || document.querySelector('.section-scrollbox') || window;
    };

    const scrollContainer = findScrollableContainer();
    let lastItemCount = 0;
    let scrollAttempts = 0;
    let noNewItemsCount = 0;
    const maxAttempts = 150; // Tingkatkan batas percobaan scroll
    const targetLeads = 1000; // Tingkatkan target agar mencakup semua

    console.log("Aggressive scroll started on:", scrollContainer);

    const autoScroll = setInterval(() => {
      // Scroll ke bawah dengan variasi untuk memicu event loading Google Maps
      if (scrollContainer === window) {
        window.scrollBy(0, 2000);
        setTimeout(() => window.scrollBy(0, -20), 50);
      } else {
        // Scroll ke paling bawah
        scrollContainer.scrollTop = scrollContainer.scrollHeight;
        
        // Jiggle: tarik sedikit ke atas lalu ke bawah lagi untuk memicu lazy loading
        setTimeout(() => {
          scrollContainer.scrollTop = scrollContainer.scrollHeight - 100;
          setTimeout(() => {
            scrollContainer.scrollTop = scrollContainer.scrollHeight;
          }, 100);
        }, 200);
      }

      scrollAttempts++;
      
      // Selector yang lebih luas untuk menghitung item
      const currentItems = document.querySelectorAll('div[role="article"], .nv2Ybe, .THL6V, .VkpSyc, .Ua940e').length;
      
      if (currentItems > lastItemCount) {
        noNewItemsCount = 0;
        lastItemCount = currentItems;
      } else {
        noNewItemsCount++;
      }

      console.log(`Attempt ${scrollAttempts}: Found ${currentItems} items. No new items for ${noNewItemsCount} attempts.`);

      // Deteksi akhir daftar yang lebih akurat
      const pageText = document.body.innerText;
      const isEnd = pageText.includes("Anda telah mencapai akhir daftar") || 
                    pageText.includes("You've reached the end of the list") ||
                    pageText.includes("Tidak ada hasil lagi") ||
                    pageText.includes("No more results") ||
                    document.querySelector('.HlvSq') !== null ||
                    document.querySelector('.PbZDve') !== null;

      // Berhenti jika:
      // 1. Sudah mencapai akhir daftar (isEnd)
      // 2. Sudah terlalu banyak percobaan tanpa item baru (noNewItemsCount >= 15)
      // 3. Sudah mencapai batas maksimal percobaan (maxAttempts)
      if (
        isEnd ||
        noNewItemsCount >= 15 || 
        scrollAttempts >= maxAttempts
      ) {
        clearInterval(autoScroll);
        console.log("Stopping scroll. Final count:", currentItems);
        
        // Tunggu ekstra agar render selesai sepenuhnya
        setTimeout(() => {
          const data = scrapeLeads();
          sendResponse({ data, count: data.length });
        }, 3000);
      }
    }, 2000); // Beri jeda sedikit lebih lama agar Maps sempat loading

    return true; 
  }
});
