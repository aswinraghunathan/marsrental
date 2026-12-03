# MARS Equipment's Chennai - Web Application

A modern, high-performance, and conversion-optimized website for **MARS Equipment's Chennai** (Since 2007) — Chennai's premier construction equipment, heavy machinery, diesel generators, and aerial boom lift rental provider located at 5/14, Nehru Nagar, Saligramam, Chennai, Tamil Nadu 600093.

---

## 🌟 Key Features

1. **Live Equipment Catalog & Filtering**:
   - Filter by categories: Earthmoving, Concrete, Generators, Boom Lifts, Road Rollers, Demolition Tools.
   - Real-time search by equipment name, capacity, and project application.
   - Comprehensive technical specifications modal (engine power, digging depth, dimensions, safety certificates).

2. **Interactive Rental Cost Calculator**:
   - Dynamic duration slider (1 to 60 days) with progressive savings badges (15% weekly discount, 30% monthly discount).
   - Operator requirement toggle with auto rate adjustment.
   - Chennai delivery zone dropdown with transparent transport fees.
   - Real-time subtotal, GST (18%), refundable security deposit, and net estimate calculation.
   - 1-click **Share to WhatsApp** with pre-formatted quote text.

3. **High-Conversion Lead Capture**:
   - Fast booking modal with direct WhatsApp and mobile dispatch integration.
   - Hero Quick-Check availability widget.
   - Floating 24/7 call and WhatsApp direct contact buttons.

4. **Local Chennai SEO & Schema**:
   - Pre-configured `LocalBusiness` / `RentalService` structured JSON-LD data.
   - Coverage for major Chennai hubs: Guindy, Ambattur, Sriperumbudur, OMR, Porur, GST Road, and Ennore.

5. **Ultra-Modern Industrial Design**:
   - Deep charcoal/slate surfaces with industrial amber/gold accents.
   - Glassmorphism, smooth CSS micro-animations, and fluid responsive layouts across Mobile, Tablet, and Desktop.

---

## 🚀 How to Run Locally

You can run this project locally with any static web server:

```bash
# Option 1: Using npx serve
npx serve . -l 3000

# Option 2: Using Python built-in server
python -m http.server 3000

# Option 3: Using VS Code Live Server extension
# Right click index.html -> Open with Live Server
```

Open your browser at `http://localhost:3000`.

---

## 🌐 Deploy to Production (Zero Setup Needed)

### 1. Deploy with Vercel
1. Push this project to your GitHub repository or install Vercel CLI (`npm i -g vercel`).
2. Run `vercel` in the project directory or import the repository in [vercel.com](https://vercel.com).
3. The included `vercel.json` will automatically configure routing and caching.

### 2. Deploy with Netlify
1. Drag and drop the `chennaiequipmentsrental` folder into [app.netlify.com/drop](https://app.netlify.com/drop).
2. Or connect your Git repository; Netlify will use `netlify.toml` automatically.

### 3. Deploy with GitHub Pages
1. Push this repository to GitHub.
2. Go to **Settings > Pages > Branch: main / root**.
3. Your site will be live at `https://<your-username>.github.io/<repo-name>/`.

---

## ⚙️ Customization Guide

- **Change WhatsApp & Phone Number**: Search for `+91 97507 77577` and `919750777577` in `index.html` and `scripts/app.js` and replace with your actual business number.
- **Add / Edit Equipment**: Open `scripts/equipment-data.js` and edit or add items to `EQUIPMENT_DATA`.
- **Edit Chennai Delivery Zones**: Open `scripts/equipment-data.js` and update `CHENNAI_ZONES`.
