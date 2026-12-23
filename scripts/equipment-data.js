// MARS Equipment's Chennai - Inventory Database
export const EQUIPMENT_CATEGORIES = [
  { id: 'all', name: 'All Equipment', icon: 'fa-cubes' },
  { id: 'earthmoving', name: 'Earthmoving & Excavation', icon: 'fa-trowel-bricks' },
  { id: 'concrete', name: 'Concrete & Mixing', icon: 'fa-fill-drip' },
  { id: 'power', name: 'Generators & Power', icon: 'fa-bolt' },
  { id: 'aerial', name: 'Boom & Scissor Lifts', icon: 'fa-arrows-up-down' },
  { id: 'compaction', name: 'Compaction & Road', icon: 'fa-road' },
  { id: 'tools', name: 'Demolition & Power Tools', icon: 'fa-hammer' }
];

export const CHENNAI_ZONES = [
  { id: 'saligramam-central', name: 'Saligramam, Vadapalani & Central Chennai', time: '30 - 45 mins', transport: 1000, popular: true },
  { id: 'guindy-central', name: 'Guindy & South Chennai', time: '45 - 60 mins', transport: 1200, popular: true },
  { id: 'omr-ecr', name: 'OMR & ECR Tech Corridor', time: '60 - 90 mins', transport: 1500, popular: true },
  { id: 'ambattur-avadi', name: 'Ambattur & Industrial Estate', time: '45 - 60 mins', transport: 1200, popular: true },
  { id: 'sriperumbudur-oragadam', name: 'Sriperumbudur & Oragadam Hub', time: '90 - 120 mins', transport: 2200, popular: true },
  { id: 'porur-poonamallee', name: 'Porur & Poonamallee Bypass', time: '60 - 75 mins', transport: 1400, popular: false },
  { id: 'tambaram-chengalpattu', name: 'Tambaram & GST Road', time: '60 - 90 mins', transport: 1800, popular: false },
  { id: 'ennore-manali', name: 'Ennore & North Port Area', time: '75 - 100 mins', transport: 2000, popular: false }
];

export const EQUIPMENT_DATA = [
  {
    id: 'excavator-210',
    name: 'Hydra-Force HF-210 Hydraulic Crawler Excavator',
    shortName: '21-Ton Crawler Excavator',
    category: 'earthmoving',
    categoryLabel: 'Earthmoving',
    image: 'assets/images/excavator.jpg',
    badge: 'Heavy Duty',
    featured: true,
    available: true,
    rating: 4.9,
    reviewsCount: 42,
    dailyRate: 9500,
    weeklyRate: 58000,
    monthlyRate: 215000,
    deposit: 25000,
    operatorRatePerDay: 1200,
    fuelType: 'Diesel',
    capacity: '1.2 m³ Bucket | 21 Ton Operating Weight',
    specs: {
      'Operating Weight': '21,500 kg',
      'Engine Power': '140 HP @ 2000 RPM (BS-IV)',
      'Max Digging Depth': '6,650 mm',
      'Max Reach': '9,900 mm',
      'Bucket Capacity': '1.20 m³ Heavy Rock Bucket',
      'Track Shoe Width': '600 mm Triple Grouser'
    },
    features: [
      'Equipped with GPS telemetry & live fuel tracking',
      'Rock breaker piping kit installed',
      'Certified commercial operator available on demand',
      'Zero downtime replacement guarantee'
    ],
    idealFor: 'Deep foundation trenching, site levelling, highway excavation, canal dredging.'
  },
  {
    id: 'concrete-mixer-titan500',
    name: 'Titan 500D Hydraulic Diesel Concrete Mixer',
    shortName: '10/7 Hydraulic Concrete Mixer',
    category: 'concrete',
    categoryLabel: 'Concrete & Mixing',
    image: 'assets/images/concrete_mixer.jpg',
    badge: 'Popular',
    featured: true,
    available: true,
    rating: 4.8,
    reviewsCount: 68,
    dailyRate: 1800,
    weeklyRate: 10500,
    monthlyRate: 38000,
    deposit: 5000,
    operatorRatePerDay: 800,
    fuelType: 'Diesel / Air-cooled',
    capacity: '500 Litres Batch Capacity (1 Bag Mix)',
    specs: {
      'Drum Capacity': '500 Litres (Unmixed) / 350 Litres (Mixed)',
      'Engine': '6.5 HP Kirloskar / Greaves Diesel Engine',
      'Hopper Type': 'Heavy duty hydraulic loader hopper',
      'Chassis': 'Sturdy M.S. channel chassis with pneumatic tow wheels',
      'Mixing Cycle': '2 to 3 minutes per batch',
      'Water Tank': 'Integrated calibrated water dosing tank (45L)'
    },
    features: [
      'High-torque heavy duty cast iron gear ring',
      'Fast hydraulic hopper cycle for maximum hourly output',
      'Includes tow-bar hitch for easy site movement',
      'Fully serviced and tested before every dispatch'
    ],
    idealFor: 'Residential slabs, commercial columns, paving works, precast casting.'
  },
  {
    id: 'generator-gentec-125kva',
    name: 'GenTec 125 kVA Acoustic Silent Diesel Generator',
    shortName: '125 kVA Silent DG Set',
    category: 'power',
    categoryLabel: 'Generators & Power',
    image: 'assets/images/diesel_generator.jpg',
    badge: 'Silent Canopy',
    featured: true,
    available: true,
    rating: 4.95,
    reviewsCount: 51,
    dailyRate: 4500,
    weeklyRate: 27000,
    monthlyRate: 92000,
    deposit: 15000,
    operatorRatePerDay: 700,
    fuelType: 'Diesel (Eco-Friendly CPCB-IV+)',
    capacity: '125 kVA / 100 kW 3-Phase 415V',
    specs: {
      'Rated Output': '125 kVA / 100 kWe at 0.8 PF',
      'Sound Level': '< 75 dBA at 1 meter (CPCB certified)',
      'Fuel Tank': '250 Litres internal base tank (14 hrs runtime)',
      'Alternator': 'Brushless, Self-Excited, IP23 Enclosure',
      'Controller': 'DeepSea / ComAp Auto-start digital controller',
      'Safety': 'Low oil pressure, high temp & emergency e-stop protection'
    },
    features: [
      'Acoustic weatherproof canopy suitable for city outdoor use',
      'Zero voltage fluctuation for sensitive electronics & cranes',
      'Includes 25m heavy duty copper cabling kit',
      'Optional diesel delivery service directly to your site'
    ],
    idealFor: 'Construction site main power, IT parks backup, film shoots, wedding events.'
  },
  {
    id: 'boom-lift-electric-80ft',
    name: 'SkyReach JLG-800AJ Articulated Boom Lift (Electric)',
    shortName: '80ft Articulated Boom Lift',
    category: 'aerial',
    categoryLabel: 'Boom & Scissor Lifts',
    image: 'assets/images/boom_lift.jpg',
    badge: 'High Reach',
    featured: true,
    available: true,
    rating: 4.9,
    reviewsCount: 29,
    dailyRate: 7500,
    weeklyRate: 46000,
    monthlyRate: 165000,
    deposit: 20000,
    operatorRatePerDay: 1000,
    fuelType: '48V Electric Battery / Hybrid',
    capacity: '230 kg Platform Capacity (2 Persons + Tools)',
    specs: {
      'Working Height': '26.4 meters (86 ft 6 in)',
      'Platform Height': '24.4 meters (80 ft)',
      'Horizontal Outreach': '15.8 meters (51 ft 10 in)',
      'Up and Over Clearance': '9.78 meters (32 ft 1 in)',
      'Platform Rotation': '180° Hydraulic',
      'Drive Speed': '4.8 km/h with 4WD rough terrain capability'
    },
    features: [
      'Zero emission, whisper quiet indoor/outdoor operation',
      '360-degree continuous turntable rotation',
      'Full safety harness and operator lanyard kit included',
      'Current safety fitness certificate & third-party load test passed'
    ],
    idealFor: 'Warehouse maintenance, glass facade cleaning, stadium lighting, MEP installations.'
  },
  {
    id: 'compactor-roller-110',
    name: 'Ammann ASC-110 Vibratory Soil Compactor Roller',
    shortName: '11-Ton Soil Compactor Roller',
    category: 'compaction',
    categoryLabel: 'Compaction & Road',
    image: 'assets/images/compactor_roller.jpg',
    badge: 'High Efficiency',
    featured: true,
    available: true,
    rating: 4.85,
    reviewsCount: 37,
    dailyRate: 6500,
    weeklyRate: 39000,
    monthlyRate: 145000,
    deposit: 18000,
    operatorRatePerDay: 1000,
    fuelType: 'Diesel',
    capacity: '11 Ton Static / 28 Ton Dynamic Centrifugal Force',
    specs: {
      'Operating Weight': '11,200 kg',
      'Drum Width': '2,130 mm (84 in)',
      'Vibration Frequency': '30 / 36 Hz Dual Amplitude',
      'Centrifugal Force': '275 kN / 160 kN',
      'Gradeability': '45% with drum drive',
      'Engine': 'Cummins 130 HP Turbocharged Diesel'
    },
    features: [
      'Padfoot shell kit available on request for cohesive soil',
      'High compaction efficiency with real-time density gauge',
      'Air-conditioned vibration-isolated operator cabin',
      'Fast mobilization across Chennai with low-bed trailer'
    ],
    idealFor: 'Sub-base soil compaction, industrial floor preparation, highway & road works.'
  },
  {
    id: 'demolition-breaker-heavy',
    name: 'Hilti / Bosch Heavy Hex Demolition Jackhammer 30kg',
    shortName: 'Hex Demolition Breaker (30kg)',
    category: 'tools',
    categoryLabel: 'Demolition & Tools',
    image: 'assets/images/hero_banner.jpg',
    badge: 'Ready Stock',
    featured: false,
    available: true,
    rating: 4.75,
    reviewsCount: 84,
    dailyRate: 900,
    weeklyRate: 5200,
    monthlyRate: 17500,
    deposit: 3000,
    operatorRatePerDay: 600,
    fuelType: '230V Single Phase Electric',
    capacity: '68 Joules Impact Energy | 1,000 BPM',
    specs: {
      'Weight': '29.5 kg',
      'Input Power': '2,000 W High Output Motor',
      'Impact Energy': '68 Joules per blow',
      'Chuck Type': '28 mm Hex Shank Quick Lock',
      'Vibration Level': 'Sub-vibration Active Response (AVR)',
      'Bits Included': '2 Pointed Chisels + 2 Flat Chisels'
    },
    features: [
      'Active Vibration Reduction (AVR) protects operator fatigue',
      'Includes 30m heavy duty 3-core industrial extension cord',
      'Comes in rugged wheeled transport trolley',
      'Extra chisels and sharpening service provided free'
    ],
    idealFor: 'Heavy concrete slab breaking, foundation removal, asphalt opening, pillar chipping.'
  },
  {
    id: 'mini-excavator-35',
    name: 'Kubota U35 Zero-Tail Mini Excavator (3.5 Ton)',
    shortName: '3.5-Ton Mini Excavator',
    category: 'earthmoving',
    categoryLabel: 'Earthmoving',
    image: 'assets/images/excavator.jpg',
    badge: 'Compact',
    featured: false,
    available: true,
    rating: 4.8,
    reviewsCount: 33,
    dailyRate: 4800,
    weeklyRate: 29000,
    monthlyRate: 108000,
    deposit: 12000,
    operatorRatePerDay: 900,
    fuelType: 'Diesel',
    capacity: '0.11 m³ Bucket | 3.5 Ton Weight',
    specs: {
      'Operating Weight': '3,590 kg',
      'Engine': 'Kubota 24.8 HP Clean Diesel',
      'Digging Depth': '3,150 mm',
      'Track Type': 'Rubber Tracks (Protects finished roads & tiles)',
      'Tail Swing': 'Zero Tail Swing for ultra tight spaces',
      'Dozer Blade': 'Hydraulic angle dozer blade equipped'
    },
    features: [
      'Rubber tracks prevent damage to paved driveways and tiles',
      'Passes through narrow 1.7m gates easily',
      'Ideal for residential city plots in Chennai core areas',
      'Low noise operation suitable for nighttime shifts'
    ],
    idealFor: 'Plumbing pipeline trenches, basement excavation, landscape grading, narrow plots.'
  },
  {
    id: 'generator-50kva',
    name: 'Kirloskar 50 kVA Silent Canopy Generator',
    shortName: '50 kVA Silent DG Set',
    category: 'power',
    categoryLabel: 'Generators & Power',
    image: 'assets/images/diesel_generator.jpg',
    badge: 'Popular',
    featured: false,
    available: true,
    rating: 4.9,
    reviewsCount: 46,
    dailyRate: 2800,
    weeklyRate: 17000,
    monthlyRate: 59000,
    deposit: 8000,
    operatorRatePerDay: 600,
    fuelType: 'Diesel',
    capacity: '50 kVA / 40 kW 415V Three Phase',
    specs: {
      'Output': '50 kVA / 40 kWe at 0.8 PF',
      'Engine': 'Kirloskar 4R1040T Turbo Diesel',
      'Sound Level': '68 dBA at 1m',
      'Fuel Tank': '120 Litres (12 hrs full load)',
      'Panel': 'Digital AMF / Auto Transfer compatible',
      'Portability': 'Lifting lugs + fork pockets'
    },
    features: [
      'Ultra quiet canopy suitable for residential construction',
      'High fuel efficiency with electronic governor',
      'Includes earth spike & 15m cable set',
      '24/7 on-call diesel refuelling support'
    ],
    idealFor: 'Apartment tower construction, night pours, emergency power standby.'
  },
  {
    id: 'scissor-lift-electric-40ft',
    name: 'Genie GS-4047 Electric Scissor Lift (40 ft)',
    shortName: '40ft Electric Scissor Lift',
    category: 'aerial',
    categoryLabel: 'Boom & Scissor Lifts',
    image: 'assets/images/boom_lift.jpg',
    badge: 'Indoor Safe',
    featured: false,
    available: true,
    rating: 4.85,
    reviewsCount: 22,
    dailyRate: 3500,
    weeklyRate: 21000,
    monthlyRate: 74000,
    deposit: 10000,
    operatorRatePerDay: 800,
    fuelType: '24V DC Deep Cycle Battery',
    capacity: '350 kg (3 Persons + Tools) Extension Deck',
    specs: {
      'Max Working Height': '13.70 m (45 ft)',
      'Platform Height': '11.70 m (39 ft)',
      'Platform Width': '1.19 m (Compact aisle access)',
      'Deck Extension': '0.91 m Slide-out extension platform',
      'Tyres': 'Non-marking solid rubber tyres',
      'Gradeability': '25%'
    },
    features: [
      'Non-marking tyres protect polished epoxy warehouse floors',
      'Fits standard double doors and elevators',
      'Proportional lift and drive control for precision positioning',
      'Smart battery charger with overnight auto shut-off'
    ],
    idealFor: 'HVAC ducting, sprinkler pipe fitting, electrical cable trays, warehouse racking.'
  }
];

export const TESTIMONIALS = [
  {
    name: 'S. Rajendran',
    role: 'Managing Director, Rajendran Infra Projects',
    location: 'Sriperumbudur Industrial Corridor',
    rating: 5,
    content: 'We rented two 21-Ton Excavators and a 125 kVA Silent DG set for our 45-acre warehouse project in Sriperumbudur. Machines were delivered within 2 hours of booking in spotless condition. Their certified operators worked seamlessly with our engineering team.',
    equipment: '21T Excavator & 125kVA Generator'
  },
  {
    name: 'M. Anand Kumar',
    role: 'Chief Project Engineer, Marina Skylines Ltd',
    location: 'OMR Road, Thoraipakkam',
    rating: 5,
    content: 'The SkyReach 80ft Boom Lift helped us complete our facade glass installation 6 days ahead of schedule. The WhatsApp instant quote and transparent daily/monthly pricing with zero hidden charges makes MARS Equipment\'s Chennai our first choice.',
    equipment: '80ft Articulated Boom Lift'
  },
  {
    name: 'K. Venkatesh',
    role: 'Proprietor, Venkatesh Builders & Promoters',
    location: 'Ambattur Industrial Estate',
    rating: 5,
    content: 'Rental prices in Chennai are usually unpredictable, but their transparent rental calculator and quick delivery to Ambattur saved us immense time and money. Concrete mixers and rollers performed with zero breakdowns.',
    equipment: 'Titan 500D Concrete Mixer'
  }
];

export const FAQS = [
  {
    q: 'How fast can equipment be delivered to my site in Chennai?',
    a: 'We dispatch directly from our Saligramam hub (5/14, Nehru Nagar, Saligramam, Chennai 600093) and partner yards across Chennai. For standard equipment like concrete mixers, generators, and compactors, delivery takes 45 to 90 minutes. Heavy crawler excavators and cranes are dispatched via our low-bed trailers within 2 to 3 hours.'
  },
  {
    q: 'Do you supply certified operators with the machinery?',
    a: 'Yes! A certified, safety-trained operator always comes included with every machine (we do not offer self-drive rentals). Our operators carry valid commercial licenses and safety induction certificates.'
  },
  {
    q: 'What are the payment, document, and security deposit requirements?',
    a: 'All rentals require 100% advance payment (full rental estimate + refundable security deposit) prior to site dispatch via UPI, NEFT/RTGS, or Card. For registered companies, we require GST Certificate, Company PAN, and a signed Rental Agreement; for individual builders, Government ID and site address proof.'
  },
  {
    q: 'What happens if a rented machine encounters a breakdown on site?',
    a: 'We offer a guaranteed 2-Hour Breakdown Response across Chennai. Our mobile service vans with spare parts and mechanics reach your site immediately. If the issue cannot be resolved on site within 4 hours, we provide an immediate machine replacement free of additional mobilization cost.'
  },
  {
    q: 'Is there a discount for monthly or long-term rentals?',
    a: 'Absolutely! Our weekly rentals include up to 15% discount and monthly long-term agreements feature up to 30% discount off standard daily rates. You can test these savings directly using our live Rental Cost Calculator on this page.'
  },
  {
    q: 'Can fuel (Diesel) be provided along with the equipment?',
    a: 'Yes! You can choose either Full Tank (100%) or Half Tank (50%) diesel level at dispatch directly in our calculator and booking form, or request on-demand bowser fuel delivery for long-term projects in Chennai.'
  }
];
