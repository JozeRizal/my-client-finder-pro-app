/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { 
  Search, 
  MapPin, 
  Star, 
  Globe, 
  Phone, 
  MessageSquare, 
  Zap, 
  AlertCircle, 
  CheckCircle2, 
  ExternalLink,
  Send,
  Trash2,
  RefreshCw,
  Key,
  Square,
  CheckSquare,
  XCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI } from "@google/genai";
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Lead {
  id: string;
  name: string;
  rating: number;
  phone: string;
  website: string;
  link: string;
  reviews?: string[];
  aiAnalysis?: {
    weaknesses: string[];
    suggestion: string;
    trend?: string;
  };
  timestamp: string;
}

interface SavedList {
  id: string;
  name: string;
  leads: Lead[];
  timestamp: string;
}

const TEMPLATES = {
  competitor: "Saya perhatikan kompetitor di sekitar [Nama_Bisnis] mulai mendominasi pencarian Google Maps.\n\nApakah Anda tertarik untuk mengoptimalkan profil Anda agar tidak tertinggal?",
  urgency: "Saya melihat profil [Nama_Bisnis] belum mencantumkan website resmi.\n\nDi era digital ini, website sangat krusial untuk membangun kepercayaan.\n\nIngin saya bantu buatkan landing page profesional?",
  painpoint: "Saya baru saja mempelajari ulasan pelanggan [Nama_Bisnis] dan melihat ada kendala terkait [Weakness].\n\nSaya memiliki solusi [Suggestion] yang bisa membantu meningkatkan rating Anda.\n\nApakah Anda ada waktu untuk diskusi singkat?",
  review_boost: "Selamat atas bisnis [Nama_Bisnis] Anda!\n\nSaya melihat Anda memiliki potensi besar, namun jumlah ulasan masih bisa ditingkatkan.\n\nApakah Anda tertarik dengan sistem otomatis untuk mendapatkan ulasan bintang 5 dari pelanggan puas Anda?",
  local_seo: "Halo, saya sedang meriset bisnis di area Anda dan menemukan [Nama_Bisnis].\n\nSayangnya, profil Anda belum muncul di 3 besar Google Maps.\n\nBoleh saya tunjukkan cara agar Anda bisa muncul di urutan teratas?",
  social_proof: "Saya melihat [Nama_Bisnis] memiliki rating yang bagus!\n\nNamun, banyak calon pelanggan yang ragu karena informasi jam operasional atau foto yang belum update.\n\nIngin saya bantu rapikan agar konversi pelanggan meningkat?",
  website_speed: "Saya mencoba membuka website [Nama_Bisnis] dan terasa agak lambat.\n\nHal ini bisa membuat calon pelanggan pergi ke kompetitor.\n\nBoleh saya bantu optimalkan kecepatannya agar pelanggan betah?",
  google_ads: "Apakah [Nama_Bisnis] pernah mencoba iklan Google?\n\nSaya melihat banyak kompetitor Anda beriklan di keyword yang sama.\n\nSaya punya strategi agar iklan Anda lebih efisien dan mendatangkan banyak leads.",
  content_marketing: "Konten visual sangat penting untuk bisnis seperti [Nama_Bisnis].\n\nSaya melihat foto-foto di profil Anda bisa dibuat lebih menarik lagi.\n\nTertarik untuk meningkatkan kualitas visual bisnis Anda di Google?",
  partnership: "Halo, saya melihat [Nama_Bisnis] memiliki reputasi yang baik.\n\nSaya memiliki beberapa ide kolaborasi digital yang bisa meningkatkan eksposur bisnis Anda ke warga lokal.\n\nApakah Anda tertarik untuk mengobrol sebentar?"
};

export default function App() {
  const [leads, setLeads] = useState<Lead[]>(() => {
    const saved = localStorage.getItem('cfp_leads');
    return saved ? JSON.parse(saved) : [];
  });
  const [keyword, setKeyword] = useState('');
  const [location, setLocation] = useState('');
  const [isScraping, setIsScraping] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState('painpoint');
  const [customMessage, setCustomMessage] = useState('');
  const [isManualMode, setIsManualMode] = useState(false);
  const [geminiKey, setGeminiKey] = useState(() => {
    return localStorage.getItem('cfp_gemini_key') || '';
  });
  const [isSending, setIsSending] = useState(false);
  const [currentSendingIndex, setCurrentSendingIndex] = useState(-1);
  const [sortOrder, setSortOrder] = useState<'none' | 'low' | 'high'>('none');
  const [savedLists, setSavedLists] = useState<SavedList[]>(() => {
    const saved = localStorage.getItem('cfp_saved_lists');
    return saved ? JSON.parse(saved) : [];
  });
  const [activeTab, setActiveTab] = useState<'repository' | 'saved'>('repository');
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const stopSendingRef = useRef(false);

  const [isExtensionInstalled, setIsExtensionInstalled] = useState(false);

  // Load data from localStorage
  useEffect(() => {
    // Listener untuk menerima data dari Ekstensi (Seamless Bridge)
    const handleMessage = (event: MessageEvent) => {
      if (event.data.type === "EXTENSION_READY") {
        setIsExtensionInstalled(true);
      }
      
      if (event.data.type === "FROM_EXTENSION_RESULTS") {
        setIsScraping(false);
        // Batalkan safety timeout
        if ((window as any).scrapeTimeout) {
          clearTimeout((window as any).scrapeTimeout);
        }

        if (event.data.error) {
          alert(event.data.error);
        } else if (event.data.data) {
          const incomingLeads = event.data.data;
          setLeads(prev => {
            const combined = [...incomingLeads, ...prev];
            return combined.filter((v, i, a) => a.findIndex(t => (t.name === v.name)) === i);
          });
          alert(`Berhasil menarik ${incomingLeads.length} data langsung dari Google Maps!`);
        }
      }
    };

    window.addEventListener("message", handleMessage);
    // Check if extension is already there
    window.postMessage({ type: "CHECK_EXTENSION" }, "*");
    
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const [isAnalyzing, setIsAnalyzing] = useState<string | null>(null);

  const analyzeLead = async (lead: Lead) => {
    if (!geminiKey) {
      alert("Masukkan Gemini API Key terlebih dahulu di menu Settings!");
      return;
    }

    setIsAnalyzing(lead.id);
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });

      const prompt = `
        Analisis ulasan pelanggan untuk bisnis "${lead.name}" berikut:
        ${lead.reviews && lead.reviews.length > 0 ? lead.reviews.join("\n") : "Tidak ada ulasan spesifik yang terbaca, tapi ratingnya adalah " + lead.rating + ". Berikan analisis umum berdasarkan rating tersebut."}

        Tugas:
        1. Identifikasi 3 poin kelemahan utama (weakness points). Prioritaskan keluhan yang terlihat baru (misal: ada keterangan "1 minggu lalu") atau yang berulang (kronis).
        2. Tentukan "Trend Status": Apakah bisnis ini sedang membaik (ulasan baru positif tapi rating lama buruk), memburuk, atau memiliki masalah kronis yang tidak selesai bertahun-tahun.
        3. Berikan 1 saran jasa/produk digital (seperti SEO, Website, Ads, atau Manajemen Sosmed) yang bisa ditawarkan oleh agensi B2B untuk memperbaiki kelemahan tersebut.

        Format JSON:
        {
          "weaknesses": ["poin 1", "poin 2", "poin 3"],
          "trend": "Membaik / Memburuk / Kronis / Stabil",
          "suggestion": "deskripsi saran jasa"
        }
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
        }
      });

      const text = response.text;
      
      if (!text) {
        throw new Error("AI tidak memberikan respon.");
      }

      try {
        // Bersihkan markdown jika ada
        const jsonStr = text.replace(/```json|```/g, "").trim();
        const analysis = JSON.parse(jsonStr);

        if (!analysis.weaknesses || !analysis.suggestion) {
          throw new Error("Format AI tidak sesuai");
        }

        setLeads(prev => prev.map(l => 
          l.id === lead.id ? { ...l, aiAnalysis: analysis } : l
        ));
      } catch (parseError) {
        console.error("JSON Parse Error:", text);
        throw new Error("AI memberikan format data yang salah. Coba lagi.");
      }
    } catch (error: any) {
      console.error("AI Analysis failed:", error);
      const errorMsg = error.message || "";
      const status = error.status || "";
      
      if (errorMsg.includes("API_KEY_INVALID") || status === 403 || status === 401) {
        alert("API Key Gemini Anda tidak valid atau tidak diizinkan. Silakan periksa kembali di menu Settings.");
      } else if (errorMsg.includes("SAFETY")) {
        alert("AI menolak menganalisis ulasan ini karena alasan keamanan/kebijakan konten.");
      } else if (status === 429) {
        alert("Quota API Gemini habis (Too Many Requests). Silakan tunggu sebentar atau gunakan API Key lain.");
      } else {
        alert(`Gagal menganalisis: ${errorMsg || "Terjadi kesalahan koneksi"} (Status: ${status})`);
      }
    } finally {
      setIsAnalyzing(null);
    }
  };

  const startRealScrape = () => {
    if (!keyword || !location) {
      alert("Masukkan Keyword dan Lokasi!");
      return;
    }

    if (!isExtensionInstalled) {
      // Jika tidak ada ekstensi, jalankan simulasi saja
      simulateScraping();
      return;
    }

    setIsScraping(true);
    
    // Safety timeout: Jika 60 detik tidak ada respon, hentikan loading
    const timeoutId = setTimeout(() => {
      if (isScraping) {
        setIsScraping(false);
        alert("Scraping terlalu lama. Pastikan Google Maps sudah menampilkan hasil pencarian.");
      }
    }, 60000);

    window.postMessage({ 
      type: "FROM_PAGE_SCRAPE", 
      keyword, 
      location 
    }, "*");

    // Simpan timeoutId jika perlu dibatalkan saat data datang
    (window as any).scrapeTimeout = timeoutId;
  };

  const moveLeadsToSaved = () => {
    if (leads.length === 0) {
      alert("Tidak ada data untuk dipindahkan!");
      return;
    }

    const date = new Date();
    const dateStr = `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
    const listName = `${(keyword || 'KEYWORD').toUpperCase()} - ${(location || 'LOKASI').toUpperCase()} - ${dateStr}`;

    const newList: SavedList = {
      id: Math.random().toString(36).substr(2, 9),
      name: listName,
      leads: [...leads],
      timestamp: new Date().toISOString()
    };

    setSavedLists(prev => [newList, ...prev]);
    setLeads([]); // Kosongkan repository setelah dipindahkan
    alert(`Data berhasil dipindahkan ke Daftar Leads dengan nama: ${listName}`);
    setActiveTab('saved');
  };

  const deleteSavedList = (id: string) => {
    if (confirm("Apakah Anda yakin ingin menghapus daftar ini?")) {
      setSavedLists(prev => prev.filter(list => list.id !== id));
    }
  };

  const exportToPDF = (list: SavedList) => {
    try {
      // Gunakan landscape agar tabel lebih luas
      const doc = new jsPDF({ orientation: 'landscape' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 14;
      const availableWidth = pageWidth - (margin * 2);
      
      // Header
      doc.setFontSize(20);
      doc.setTextColor(79, 70, 229); // Indigo-600
      doc.text("CLIENT FINDER PRO - LEAD REPORT", 14, 22);
      
      doc.setFontSize(12);
      doc.setTextColor(100);
      doc.text(`Daftar: ${list.name}`, 14, 32);
      doc.text(`Tanggal Ekspor: ${new Date().toLocaleString()}`, 14, 38);
      doc.text(`Total Leads: ${list.leads.length}`, 14, 44);
      
      // Table
      const tableData = list.leads.map((lead, index) => [
        index + 1,
        lead.name,
        lead.rating,
        lead.phone === "N/A" ? "-" : `+${lead.phone}`,
        lead.website === "None" ? "-" : lead.website,
        lead.aiAnalysis ? lead.aiAnalysis.weaknesses.join("\n• ").replace(/^/, "• ") : "-",
        lead.aiAnalysis ? lead.aiAnalysis.trend : "-",
        lead.aiAnalysis ? lead.aiAnalysis.suggestion : "-"
      ]);

      autoTable(doc, {
        startY: 52,
        head: [['No', 'Nama Bisnis', 'Rating', 'Telepon', 'Website', 'Kelemahan', 'Tren', 'Saran AI']],
        body: tableData,
        headStyles: { 
          fillColor: [79, 70, 229], 
          fontSize: 10,
          cellPadding: 4
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { top: 52, left: margin, right: margin },
        styles: { 
          fontSize: 8.5, 
          cellPadding: 4, 
          overflow: 'linebreak',
          halign: 'left',
          valign: 'top',
          lineColor: [226, 232, 240],
          lineWidth: 0.1
        },
        columnStyles: {
          0: { cellWidth: availableWidth * 0.06 }, // 6% - No (Dilebarkan agar angka 2-3 digit tidak turun)
          1: { cellWidth: availableWidth * 0.15 }, // 15% - Nama Bisnis
          2: { cellWidth: availableWidth * 0.06 }, // 6% - Rating
          3: { cellWidth: availableWidth * 0.10 }, // 10% - Telepon
          4: { cellWidth: availableWidth * 0.12 }, // 12% - Website
          5: { cellWidth: availableWidth * 0.20 }, // 20% - Kelemahan
          6: { cellWidth: availableWidth * 0.08 }, // 8% - Tren
          7: { cellWidth: availableWidth * 0.23 }  // 23% - Saran AI
        },
        theme: 'striped'
      });

      doc.save(`Leads_${list.name.replace(/\s+/g, '_')}_${new Date().getTime()}.pdf`);
    } catch (error) {
      console.error("PDF Export Error:", error);
      alert("Gagal mengekspor PDF. Silakan coba lagi.");
    }
  };

  const getSortedLeads = () => {
    const sorted = [...leads];
    if (sortOrder === 'low') {
      return sorted.sort((a, b) => a.rating - b.rating);
    } else if (sortOrder === 'high') {
      return sorted.sort((a, b) => b.rating - a.rating);
    }
    return sorted;
  };

  // Save data to localStorage
  useEffect(() => {
    localStorage.setItem('cfp_leads', JSON.stringify(leads));
  }, [leads]);

  useEffect(() => {
    localStorage.setItem('cfp_saved_lists', JSON.stringify(savedLists));
  }, [savedLists]);

  const saveKey = (key: string) => {
    const trimmedKey = key.trim();
    setGeminiKey(trimmedKey);
    localStorage.setItem('cfp_gemini_key', trimmedKey);
  };

  const simulateScraping = () => {
    if (!keyword || !location) {
      alert("Masukkan Keyword dan Lokasi!");
      return;
    }

    setIsScraping(true);
    
    // Simulate network delay
    setTimeout(() => {
      const mockLeads: Lead[] = [
        {
          id: Math.random().toString(36).substr(2, 9),
          name: `${keyword} ${location} A`,
          rating: 3.8,
          phone: "628123456789",
          website: "None",
          link: "https://maps.google.com",
          timestamp: new Date().toISOString()
        },
        {
          id: Math.random().toString(36).substr(2, 9),
          name: `${keyword} ${location} B`,
          rating: 4.5,
          phone: "628987654321",
          website: "https://business-b.com",
          link: "https://maps.google.com",
          timestamp: new Date().toISOString()
        },
        {
          id: Math.random().toString(36).substr(2, 9),
          name: `${keyword} ${location} C`,
          rating: 3.2,
          phone: "628111222333",
          website: "None",
          link: "https://maps.google.com",
          timestamp: new Date().toISOString()
        }
      ];

      setLeads(prev => [...mockLeads, ...prev].filter((v, i, a) => a.findIndex(t => (t.name === v.name)) === i));
      setIsScraping(false);
    }, 2000);
  };
  const clearLeads = () => {
    if (confirm("Hapus semua data leads?")) {
      setLeads([]);
    }
  };

  const generateAIIcebreaker = async (lead: Lead) => {
    if (!geminiKey) return "";
    
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Anda adalah seorang konsultan bisnis digital. Buatkan 1 kalimat pembuka (icebreaker) WhatsApp yang ditujukan kepada PEMILIK bisnis "${lead.name}" (rating: ${lead.rating}). 
        
        Tujuan: Mengapresiasi bisnis mereka atau menyebutkan bahwa Anda baru saja melihat profil Google Maps mereka sebagai pembuka percakapan B2B yang ramah.
        Tone: Profesional, ramah, dan tidak kaku (Bahasa Indonesia).
        
        CONTOH YANG BENAR: "Selamat pagi, saya baru saja melihat profil ${lead.name} di Google Maps dan sangat terkesan dengan dedikasi Anda dalam menjaga kualitas layanan."
        CONTOH YANG SALAH: "Ayo datang ke ${lead.name} sekarang!" (Ini salah karena ini promosi ke pelanggan, bukan ke pemilik).
        
        PENTING: Hanya berikan 1 kalimat pesannya saja. JANGAN berikan kata pengantar, penjelasan, atau tanda kutip.`,
      });
      
      let text = response.text || "";
      // Clean up any potential AI preamble or quotes
      text = text.replace(/^["']|["']$/g, '').trim();
      if (text.includes(':')) {
        const parts = text.split(':');
        if (parts.length > 1 && parts[0].length < 50) {
          text = parts[parts.length - 1].trim();
        }
      }
      return text;
    } catch (error: any) {
      console.error("Gemini Error:", error);
      return "";
    }
  };

  const sendBulkWA = async () => {
    const selectedLeads = leads.filter(l => selectedLeadIds.includes(l.id));
    if (selectedLeads.length === 0) {
      alert("Pilih setidaknya satu lead untuk dikirim pesan!");
      return;
    }
    
    setIsSending(true);
    stopSendingRef.current = false;

    for (let i = 0; i < selectedLeads.length; i++) {
      if (stopSendingRef.current) {
        console.log("Pengiriman dihentikan oleh pengguna.");
        break;
      }

      setCurrentSendingIndex(i);
      const lead = selectedLeads[i];
      
      let message = "";
      
      if (isManualMode) {
        message = customMessage.replace(/\[Nama_Bisnis\]/g, lead.name);
      } else {
        message = TEMPLATES[selectedTemplate as keyof typeof TEMPLATES].replace("[Nama_Bisnis]", lead.name);
        
        if (selectedTemplate === 'painpoint' && lead.aiAnalysis) {
          const trendText = lead.aiAnalysis.trend === 'Kronis' ? "yang tampaknya sudah lama terjadi" : "";
          message = message.replace("[Weakness]", `${lead.aiAnalysis.weaknesses[0]} ${trendText}`.trim());
          message = message.replace("[Suggestion]", lead.aiAnalysis.suggestion);
        }
      }
      
      if (geminiKey) {
        const icebreaker = await generateAIIcebreaker(lead);
        if (icebreaker) {
          message = `${icebreaker}\n\n${message}`;
        } else {
          message = `Halo ${lead.name},\n\n${message}`;
        }
      } else {
        message = `Halo ${lead.name},\n\n${message}`;
      }

      if (lead.phone === "N/A") {
        console.log(`Skipping ${lead.name} - No phone number`);
        continue;
      }

      const waUrl = `https://wa.me/${lead.phone}?text=${encodeURIComponent(message)}`;
      window.open(waUrl, '_blank');

      // Random delay 5-10 seconds for demo (real extension uses 15-30)
      const delay = Math.floor(Math.random() * (10000 - 5000 + 1) + 5000);
      await new Promise(resolve => setTimeout(resolve, delay));
    }

    setIsSending(false);
    setCurrentSendingIndex(-1);
    if (stopSendingRef.current) {
      alert("Pengiriman dihentikan.");
    } else {
      alert("Pengiriman massal selesai!");
    }
  };

  const toggleLeadSelection = (id: string) => {
    setSelectedLeadIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedLeadIds.length === leads.length) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(leads.map(l => l.id));
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B] font-sans selection:bg-indigo-100">
      {/* Sidebar / Navigation Simulation */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="bg-indigo-600 p-1.5 rounded-lg">
                <Zap className="w-5 h-5 text-white fill-current" />
              </div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900">
                CLIENT FINDER <span className="text-indigo-600">PRO</span>
              </h1>
            </div>
            <p className="text-slate-500 text-sm font-medium">Mesin Pencetak Klien B2B Otomatis</p>
          </div>
          
          <div className="flex items-center gap-3">
            <div className="relative group">
              <div className="absolute -inset-0.5 bg-gradient-to-r from-indigo-500 to-purple-600 rounded-xl blur opacity-25 group-hover:opacity-50 transition duration-1000 group-hover:duration-200"></div>
              <div className="relative flex items-center gap-2 bg-white px-4 py-2.5 rounded-xl border border-slate-200 shadow-sm">
                <Key className="w-4 h-4 text-indigo-500" />
                <input 
                  type="password" 
                  placeholder="Gemini API Key" 
                  value={geminiKey}
                  onChange={(e) => saveKey(e.target.value)}
                  className="bg-transparent border-none focus:ring-0 text-xs w-32 font-mono"
                />
              </div>
            </div>
          </div>
        </header>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 bg-slate-200/50 p-1 rounded-xl w-fit mb-8">
          <button 
            onClick={() => setActiveTab('repository')}
            className={`px-6 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'repository' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Repositori Leads
          </button>
          <button 
            onClick={() => setActiveTab('saved')}
            className={`px-6 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === 'saved' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
          >
            Daftar Leads ({savedLists.length})
          </button>
        </div>

        <main className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Left Column: Controls */}
          <div className="lg:col-span-4 space-y-6">
            
            {/* Search Card */}
            <section className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
              <h2 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-6 flex items-center gap-2">
                <Search className="w-4 h-4" />
                Parameter Target
              </h2>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1.5">Kata Kunci Bisnis</label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="misal: Kedai Kopi, Dokter Gigi"
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1.5">Lokasi / Kota</label>
                  <div className="relative">
                    <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input 
                      type="text" 
                      placeholder="misal: Jakarta, Bali"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all"
                    />
                  </div>
                </div>

                    <button 
                      onClick={startRealScrape}
                      disabled={isScraping}
                      className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white font-bold py-3 rounded-xl shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-2 mt-2"
                    >
                      {isScraping ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <div className="flex flex-col items-center">
                            <span className="text-xs">OTOMATISASI MAPS...</span>
                            <span className="text-[8px] opacity-70 font-normal">Membuka & Mencari di Google Maps</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <Zap className="w-4 h-4 fill-current" />
                          {isExtensionInstalled ? "Mulai Scraping Otomatis" : "Simulasi Scraping (Demo)"}
                        </>
                      )}
                    </button>
                <p className="text-[10px] text-center text-slate-400 italic">
                  *Aplikasi akan otomatis membuka tab Google Maps dan mencari keyword Anda.
                </p>
              </div>
            </section>

            {/* Outreach Card */}
            <section className="bg-slate-900 text-white p-6 rounded-2xl shadow-xl border border-slate-800">
              <h2 className="text-sm font-bold text-indigo-400 uppercase tracking-wider mb-6 flex items-center gap-2">
                <MessageSquare className="w-4 h-4" />
                Kirim Whatsapp
              </h2>

              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase">Template Copywriting</label>
                  <button 
                    onClick={() => setIsManualMode(!isManualMode)}
                    className={`text-xs font-bold px-4 py-2 rounded-xl transition-all shadow-sm ${isManualMode ? 'bg-indigo-600 text-white ring-2 ring-indigo-500/20' : 'bg-slate-800 text-slate-400 hover:text-white border border-slate-700'}`}
                  >
                    {isManualMode ? 'Mode Template' : 'Ketik Manual'}
                  </button>
                </div>

                {!isManualMode ? (
                  <div className="space-y-3">
                    <div className="relative">
                      <select 
                        value={selectedTemplate}
                        onChange={(e) => setSelectedTemplate(e.target.value)}
                        className={`w-full bg-slate-800 border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all ${selectedTemplate === 'painpoint' ? 'border-indigo-500/50 ring-1 ring-indigo-500/20' : 'border-slate-700'}`}
                      >
                        <option value="painpoint" className="bg-slate-900 text-indigo-400 font-bold">✨ Pain Point: Solusi AI (Direkomendasikan)</option>
                        <option value="competitor">Reptilian: Takut Tertinggal (FOMO)</option>
                        <option value="urgency">Reptilian: Urgensi Bertahan Hidup</option>
                        <option value="review_boost">Review Booster: Ulasan Otomatis</option>
                        <option value="local_seo">Local SEO: Ranking 3 Besar</option>
                        <option value="social_proof">Social Proof: Update Profil</option>
                        <option value="website_speed">Speed: Optimasi Website</option>
                        <option value="google_ads:">Ads: Iklan Google Efisien</option>
                        <option value="content_marketing">Visual: Konten Menarik</option>
                        <option value="partnership">Partner: Kolaborasi Lokal</option>
                      </select>
                      {selectedTemplate === 'painpoint' && (
                        <div className="absolute -top-2 -right-2 bg-indigo-600 text-[8px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-tighter shadow-lg">
                          Best
                        </div>
                      )}
                    </div>

                    <div className={`p-4 rounded-xl border italic text-xs leading-relaxed transition-all ${selectedTemplate === 'painpoint' ? 'bg-indigo-950/30 border-indigo-500/30 text-indigo-200' : 'bg-slate-800/50 border-slate-700/50 text-slate-300'}`}>
                      "{TEMPLATES[selectedTemplate as keyof typeof TEMPLATES]}"
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <textarea 
                      value={customMessage}
                      onChange={(e) => setCustomMessage(e.target.value)}
                      placeholder="Ketik pesan Anda di sini... Gunakan [Nama_Bisnis] untuk nama otomatis."
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 outline-none min-h-[120px] resize-none"
                    />
                    <p className="text-[9px] text-slate-500 italic">
                      Gunakan tag <span className="text-indigo-400 font-bold">[Nama_Bisnis]</span> untuk menyisipkan nama bisnis secara otomatis.
                    </p>
                  </div>
                )}

                <div className="flex items-center gap-2 text-[10px] text-slate-400 bg-slate-800 p-3 rounded-lg">
                  <AlertCircle className="w-4 h-4 text-yellow-500 shrink-0" />
                  <span>Sistem akan memberikan jeda 5-10 detik antar pesan untuk keamanan akun WhatsApp Anda.</span>
                </div>

                <div className="flex flex-col gap-3">
                  <button 
                    onClick={sendBulkWA}
                    disabled={isSending || (activeTab === 'repository' ? selectedLeadIds.length === 0 : leads.length === 0)}
                    className="w-full bg-green-500 hover:bg-green-600 disabled:bg-slate-700 text-white font-bold py-3 rounded-xl shadow-lg shadow-green-900/20 transition-all flex items-center justify-center gap-2"
                  >
                    {isSending ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        Mengirim {currentSendingIndex + 1}/{selectedLeadIds.length}
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        Kirim ke {selectedLeadIds.length} Terpilih
                      </>
                    )}
                  </button>

                  {isSending && (
                    <button 
                      onClick={() => stopSendingRef.current = true}
                      className="w-full bg-red-500 hover:bg-red-600 text-white font-bold py-3 rounded-xl shadow-lg shadow-red-900/20 transition-all flex items-center justify-center gap-2"
                    >
                      <XCircle className="w-4 h-4" />
                      Stop Pengiriman
                    </button>
                  )}
                </div>
              </div>
            </section>
          </div>

          {/* Right Column: Data Table */}
          <div className="lg:col-span-8">
            {activeTab === 'repository' ? (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-6 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white sticky top-0 z-10">
                  <div className="flex items-center gap-3">
                    <h3 className="font-bold text-slate-800">Repositori Leads</h3>
                    <span className="bg-indigo-50 text-indigo-600 text-[10px] font-black px-2 py-0.5 rounded-full uppercase">
                      {leads.length} Data
                    </span>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    <select 
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value as any)}
                      className="text-[10px] font-bold bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="none">Urutkan: Default</option>
                      <option value="high">Rating Tertinggi</option>
                      <option value="low">Rating Terendah</option>
                    </select>

                    <button 
                      onClick={moveLeadsToSaved}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all shadow-md shadow-indigo-100"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Pindahkan ke Daftar Leads
                    </button>

                    <button 
                      onClick={clearLeads}
                      className="p-2 text-slate-400 hover:text-red-500 transition-colors"
                      title="Clear all leads"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                
                {isScraping && (
                  <div className="flex items-center gap-2 text-indigo-600 animate-pulse px-6 py-2 bg-indigo-50/50">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    <span className="text-[10px] font-bold uppercase tracking-widest">Scraping Mendalam Sedang Berjalan...</span>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/50 border-b border-slate-100">
                        <th className="px-6 py-4 w-10">
                          <button 
                            onClick={toggleSelectAll}
                            className="text-slate-400 hover:text-indigo-600 transition-colors"
                          >
                            {selectedLeadIds.length === leads.length && leads.length > 0 ? (
                              <CheckSquare className="w-5 h-5 text-indigo-600" />
                            ) : (
                              <Square className="w-5 h-5" />
                            )}
                          </button>
                        </th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">Nama Bisnis</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">Rating & Masalah (Pain Points)</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">Kehadiran Digital</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      <AnimatePresence mode="popLayout">
                        {getSortedLeads().length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-6 py-20 text-center">
                              <div className="flex flex-col items-center gap-3 opacity-20">
                                <Search className="w-12 h-12" />
                                <p className="text-sm font-bold">Belum ada data. Mulai scraping sekarang.</p>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          getSortedLeads().map((lead, idx) => (
                            <motion.tr 
                              key={lead.id}
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, x: -20 }}
                              transition={{ delay: idx * 0.05 }}
                              className={`group hover:bg-slate-50 transition-colors ${isSending && currentSendingIndex === idx ? 'bg-indigo-50' : ''} ${selectedLeadIds.includes(lead.id) ? 'bg-indigo-50/30' : ''}`}
                            >
                              <td className="px-6 py-5">
                                <button 
                                  onClick={() => toggleLeadSelection(lead.id)}
                                  className="text-slate-300 hover:text-indigo-600 transition-colors"
                                >
                                  {selectedLeadIds.includes(lead.id) ? (
                                    <CheckSquare className="w-5 h-5 text-indigo-600" />
                                  ) : (
                                    <Square className="w-5 h-5" />
                                  )}
                                </button>
                              </td>
                              <td className="px-6 py-5">
                              <div className="flex flex-col">
                                <span className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors">{lead.name}</span>
                                <span className="text-[10px] text-slate-400 font-mono mt-1">{lead.id}</span>
                              </div>
                            </td>
                            <td className="px-6 py-5">
                              <div className="flex flex-wrap gap-2">
                                <div className="flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-lg">
                                  <Star className={`w-3 h-3 ${lead.rating < 4 ? 'text-red-500 fill-red-500' : 'text-yellow-500 fill-yellow-500'}`} />
                                  <span className="text-xs font-bold font-mono">{lead.rating}</span>
                                </div>
                                {lead.rating < 4.0 && (
                                  <span className="bg-red-50 text-red-600 text-[10px] font-bold px-2 py-1 rounded-lg border border-red-100 flex items-center gap-1">
                                    <AlertCircle className="w-3 h-3" />
                                    RATING RENDAH
                                  </span>
                                )}
                              </div>

                              {/* AI Insights Section */}
                              <div className="mt-3">
                                {lead.aiAnalysis ? (
                                  <div className="bg-indigo-50/50 p-3 rounded-xl border border-indigo-100">
                                    <div className="flex items-center justify-between mb-2">
                                      <div className="text-[10px] font-black text-indigo-600 uppercase flex items-center gap-1">
                                        <Zap className="w-3 h-3" /> Analisis AI
                                      </div>
                                      <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-tighter ${
                                        lead.aiAnalysis.trend === 'Membaik' ? 'bg-green-100 text-green-700' :
                                        lead.aiAnalysis.trend === 'Memburuk' ? 'bg-red-100 text-red-700' :
                                        lead.aiAnalysis.trend === 'Kronis' ? 'bg-orange-100 text-orange-700' :
                                        'bg-blue-100 text-blue-700'
                                      }`}>
                                        {lead.aiAnalysis.trend || 'Stabil'}
                                      </span>
                                    </div>
                                    <ul className="text-[11px] text-slate-600 list-disc ml-3 mb-2 space-y-1">
                                      {lead.aiAnalysis.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                                    </ul>
                                    <div className="text-[11px] font-bold text-indigo-700 bg-white p-2 rounded-lg border border-indigo-50 shadow-sm">
                                      💡 {lead.aiAnalysis.suggestion}
                                    </div>
                                  </div>
                                ) : (
                                  <button 
                                    onClick={() => analyzeLead(lead)}
                                    disabled={isAnalyzing === lead.id}
                                    className="text-[10px] flex items-center gap-1.5 text-indigo-600 hover:text-indigo-800 font-black uppercase tracking-widest transition-all"
                                  >
                                    {isAnalyzing === lead.id ? (
                                      <RefreshCw className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Zap className="w-3 h-3" />
                                    )}
                                    {isAnalyzing === lead.id ? "Menganalisis..." : "Analisis Masalah"}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-5">
                              <div className="flex flex-wrap gap-2">
                                {lead.website === "None" ? (
                                  <span className="bg-amber-50 text-amber-600 text-[10px] font-bold px-2 py-1 rounded-lg border border-amber-100 flex items-center gap-1">
                                    <Globe className="w-3 h-3" />
                                    TANPA WEBSITE
                                  </span>
                                ) : (
                                  <span className="bg-blue-50 text-blue-600 text-[10px] font-bold px-2 py-1 rounded-lg border border-blue-100 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" />
                                    ADA WEBSITE
                                  </span>
                                )}
                                <div className="flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-lg">
                                  <Phone className="w-3 h-3 text-slate-400" />
                                  <span className="text-xs font-mono">
                                    {lead.phone === "N/A" ? "Tanpa No HP" : `+${lead.phone}`}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-5">
                              <div className="flex items-center gap-2">
                                <a 
                                  href={lead.link} 
                                  target="_blank" 
                                  rel="noreferrer"
                                  className="p-2 bg-slate-100 hover:bg-indigo-100 text-slate-500 hover:text-indigo-600 rounded-lg transition-all"
                                >
                                  <ExternalLink className="w-4 h-4" />
                                </a>
                                <button 
                                  onClick={() => {
                                    if (lead.phone === "N/A") {
                                      alert("Bisnis ini tidak memiliki nomor telepon yang terdeteksi.");
                                      return;
                                    }
                                    let msg = TEMPLATES[selectedTemplate as keyof typeof TEMPLATES].replace("[Nama_Bisnis]", lead.name);
                                    if (selectedTemplate === 'painpoint' && lead.aiAnalysis) {
                                      const trendText = lead.aiAnalysis.trend === 'Kronis' ? "yang tampaknya sudah lama terjadi" : "";
                                      msg = msg.replace("[Weakness]", `${lead.aiAnalysis.weaknesses[0]} ${trendText}`.trim());
                                      msg = msg.replace("[Suggestion]", lead.aiAnalysis.suggestion);
                                    }
                                    window.open(`https://wa.me/${lead.phone}?text=${encodeURIComponent(msg)}`, '_blank');
                                  }}
                                  className={`p-2 rounded-lg transition-all ${lead.phone === "N/A" ? 'bg-slate-100 text-slate-300 cursor-not-allowed' : 'bg-green-100 hover:bg-green-200 text-green-600'}`}
                                >
                                  <MessageSquare className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </motion.tr>
                        ))
                      )}
                    </AnimatePresence>
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-slate-800 flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-indigo-600" />
                  Daftar Leads Tersimpan
                </h3>
                <p className="text-xs text-slate-500 italic">*Data tersimpan di browser Anda</p>
              </div>

              {savedLists.length === 0 ? (
                <div className="bg-white rounded-2xl p-12 text-center border border-dashed border-slate-300">
                  <div className="bg-slate-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Zap className="w-6 h-6 text-slate-300" />
                  </div>
                  <h4 className="text-slate-500 font-bold mb-1">Daftar Masih Kosong</h4>
                  <p className="text-slate-400 text-sm">Pindahkan data dari Repository untuk menyimpannya di sini.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {savedLists.map((list) => (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      key={list.id} 
                      className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200 hover:border-indigo-200 transition-all group"
                    >
                      <div className="flex items-center justify-between mb-4">
                        <div>
                          <h4 className="font-black text-slate-900 group-hover:text-indigo-600 transition-colors uppercase tracking-tight">
                            {list.name}
                          </h4>
                          <p className="text-[10px] text-slate-400 font-medium">
                            Disimpan pada {new Date(list.timestamp).toLocaleString()} • {list.leads.length} Leads
                          </p>
                        </div>
                        <button 
                          onClick={() => deleteSavedList(list.id)}
                          className="p-2 text-slate-300 hover:text-red-500 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {list.leads.slice(0, 5).map((l, idx) => (
                          <span key={idx} className="bg-slate-50 text-slate-600 text-[10px] px-2 py-1 rounded-lg border border-slate-100">
                            {l.name}
                          </span>
                        ))}
                        {list.leads.length > 5 && (
                          <span className="bg-indigo-50 text-indigo-600 text-[10px] px-2 py-1 rounded-lg font-bold">
                            +{list.leads.length - 5} lainnya
                          </span>
                        )}
                      </div>
                      
                      <div className="mt-6 pt-4 border-t border-slate-50 flex justify-between items-center">
                        <button 
                          onClick={() => exportToPDF(list)}
                          className="text-slate-500 text-xs font-bold flex items-center gap-1.5 hover:text-indigo-600 transition-all"
                        >
                          Ekspor PDF
                        </button>
                        <button 
                          onClick={() => {
                            setLeads(list.leads);
                            setActiveTab('repository');
                            alert("Data dikembalikan ke Repository untuk dianalisis/outreach.");
                          }}
                          className="text-indigo-600 text-xs font-bold flex items-center gap-1.5 hover:gap-2 transition-all"
                        >
                          Buka di Repository <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        </main>

        {/* Footer */}
        <footer className="mt-12 pt-8 border-t border-slate-200 text-center">
          <p className="text-slate-400 text-sm font-medium">
            Client Finder Pro V 2.0 - By Joze Rizal
          </p>
        </footer>
      </div>
    </div>
  );
}

