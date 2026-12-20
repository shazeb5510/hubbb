export interface PakistanCity {
  name: string;
  province: string;
  areas: readonly string[];
}

export const PAKISTAN_CITIES: readonly PakistanCity[] = [
  {
    name: 'Karachi',
    province: 'Sindh',
    areas: [
      'University Road',
      'Gulshan-e-Iqbal',
      'Gulistan-e-Johar',
      'Clifton',
      'DHA (Defence)',
      'North Nazimabad',
      'Nazimabad',
      'PECHS',
      'Bahadurabad',
      'Tariq Road',
      'Saddar',
      'Federal B Area',
      'Scheme 33',
      'Karsaz',
      'Shahrah-e-Faisal',
      'Defence View',
      'Malir',
      'Malir Cantt',
      'Model Colony',
      'Korangi',
      'Landhi',
      'North Karachi',
      'Surjani Town',
      'Garden East & West',
      'Clifton Block 2–9',
      'Mehmoodabad',
      'Liaquatabad',
      'Bahria Town Karachi',
    ],
  },
  {
    name: 'Lahore',
    province: 'Punjab',
    areas: [
      'Gulberg',
      'DHA (Defence)',
      'Model Town',
      'Johar Town',
      'Bahria Town Lahore',
      'Wapda Town',
      'Garden Town',
      'Faisal Town',
      'Township',
      'Allama Iqbal Town',
      'Lahore Cantt',
      'Cavalry Ground',
      'Askari',
      'Shadman',
      'Mall Road',
      'Muslim Town',
      'Valencia Town',
      'LDA Avenue',
      'Lake City',
      'Anarkali',
      'Samanabad',
      'Sabzazar',
      'Paragon City',
      'Raiwind Road',
      'Thokar Niaz Baig',
    ],
  },
  {
    name: 'Islamabad',
    province: 'ICT',
    areas: [
      'Sector F-6',
      'Sector F-7',
      'Sector F-8',
      'Sector F-10',
      'Sector F-11',
      'Sector G-6',
      'Sector G-7',
      'Sector G-8',
      'Sector G-9',
      'Sector G-10',
      'Sector G-11',
      'Sector G-13',
      'Sector G-15',
      'Sector H-8',
      'Sector H-9',
      'Sector H-12 (NUST)',
      'Sector I-8',
      'Sector I-9',
      'Sector I-10',
      'Sector E-7',
      'Sector E-11',
      'Sector D-12',
      'Blue Area',
      'B-17 Multi Gardens',
      'DHA Islamabad',
      'Bahria Enclave',
      'Chak Shahzad',
      'Bani Gala',
    ],
  },
  {
    name: 'Rawalpindi',
    province: 'Punjab',
    areas: [
      'Saddar',
      'Satellite Town',
      'Bahria Town Rawalpindi',
      'Chaklala Scheme 3',
      'Shamsabad',
      'Commercial Market',
      'Westridge',
      'Peshawar Road',
      'Adiala Road',
      'Askari 1–14',
      'Chakri Road',
      'Gulraiz Housing',
      'Media Town',
      'PWD Housing',
      'Chandni Chowk',
      'Faizabad',
      'Sixth Road',
    ],
  },
  {
    name: 'Faisalabad',
    province: 'Punjab',
    areas: [
      'Peoples Colony',
      'Madina Town',
      'D Ground',
      'Satyana Road',
      'Susan Road',
      'Kohinoor City',
      'Civil Lines',
      'Gulberg',
      'Jaranwala Road',
      'Sargodha Road',
      'Millat Town',
      'Eden Valley',
      'Canal Road',
      'Batala Colony',
      'Lyallpur Town',
    ],
  },
  {
    name: 'Multan',
    province: 'Punjab',
    areas: [
      'Cantt',
      'Model Town',
      'Bosan Road',
      'Gulgasht Colony',
      'New Multan',
      'Shah Rukn-e-Alam',
      'DHA Multan',
      'Wapda Town',
      'Buch Executive Villas',
      'Nishtar Road',
      'Mumtazabad',
      'Officers Colony',
      'Chungi No. 9',
      'Royal Orchard',
    ],
  },
  {
    name: 'Peshawar',
    province: 'KPK',
    areas: [
      'University Town',
      'Hayatabad',
      'University Road',
      'Peshawar Cantt',
      'Saddar',
      'Warsak Road',
      'DHA Peshawar',
      'Regi Model Town',
      'Gulbahar',
      'Tehkal',
      'Board Bazar',
      'Ring Road',
      'Askari',
      'Charsadda Road',
      'Dalazak Road',
    ],
  },
  {
    name: 'Quetta',
    province: 'Balochistan',
    areas: [
      'Jinnah Town',
      'Model Town',
      'Satellite Town',
      'Quetta Cantt',
      'Samungli Road',
      'Sariab Road',
      'Zarghoon Road',
      'Shahbaz Town',
      'Chiltan Housing',
      'Hanna Urak',
      'Brewery Road',
      'Airport Road',
    ],
  },
  {
    name: 'Hyderabad',
    province: 'Sindh',
    areas: [
      'Latifabad',
      'Qasimabad',
      'Auto Bhan Road',
      'Hyderabad Cantt',
      'Citizen Colony',
      'Defence Housing',
      'Hirabad',
      'Wadhu Wah Road',
      'Naseem Nagar',
      'Saddar',
      'Thandi Sarak',
      'Kotri Site',
    ],
  },
  {
    name: 'Gujranwala',
    province: 'Punjab',
    areas: [
      'Model Town',
      'Satellite Town',
      'DC Colony',
      'Master City',
      'Citi Housing',
      'Peoples Colony',
      'Gujranwala Cantt',
      'Wapda Town',
      'Civil Lines',
      'Rahwali',
      'GT Road',
    ],
  },
  {
    name: 'Sialkot',
    province: 'Punjab',
    areas: [
      'Sialkot Cantt',
      'Model Town',
      'Citi Housing Sialkot',
      'Paris Road',
      'Kashmir Road',
      'Defence Road',
      'Ugoki',
      'Mughalpura',
      'Shatab Garh',
      'Daska Road',
    ],
  },
  {
    name: 'Bahawalpur',
    province: 'Punjab',
    areas: [
      'Model Town A',
      'Model Town B',
      'Model Town C',
      'University Chowk',
      'Baghdad-ul-Jadid',
      'DHA Bahawalpur',
      'Satellite Town',
      'Bahawalpur Cantt',
      'Shadab Colony',
      'Civil Lines',
    ],
  },
  {
    name: 'Sargodha',
    province: 'Punjab',
    areas: [
      'Satellite Town',
      'University Road',
      'Sargodha Cantt',
      'Civil Lines',
      'Model Town',
      'Queens Road',
      'Lahore Road',
      'Faisalabad Road',
      'Shadman Colony',
      'Khayaban-e-Naveed',
    ],
  },
  {
    name: 'Abbottabad',
    province: 'KPK',
    areas: [
      'Supply Bazar',
      'Mandian',
      'Jinnahabad',
      'Abbottabad Cantt',
      'Nawan Shehr',
      'Habibullah Colony',
      'Mirpur',
      'Link Road',
      'Kakul Road',
      'Bilal Town',
    ],
  },
  {
    name: 'Mardan',
    province: 'KPK',
    areas: [
      'Sheikh Maltoon Town',
      'Mardan Cantt',
      'Nowshera Road',
      'Baghdada',
      'Shamsi Road',
      'Charsadda Road',
      'College Chowk',
      'Par Hoti',
    ],
  },
  {
    name: 'Sukkur',
    province: 'Sindh',
    areas: [
      'Military Road',
      'Barrage Colony',
      'Shikarpur Road',
      'Airport Road',
      'Sindh Muslim Society',
      'New Pind',
      'Queens Road',
      'Rohri',
    ],
  },
  {
    name: 'Gujrat',
    province: 'Punjab',
    areas: [
      'Marghzar Colony',
      'Fawara Chowk',
      'Bhimber Road',
      'Sargodha Road',
      'Shadman Colony',
      'Model Town',
      'Service Mor',
      'Jalalpur Jattan Road',
    ],
  },
  {
    name: 'Sheikhupura',
    province: 'Punjab',
    areas: [
      'Civil Lines',
      'Housing Colony',
      'Lahore Road',
      'Faisalabad Road',
      'Stadium Park',
      'Sargodha Road',
      'Khaled Road',
    ],
  },
  {
    name: 'Rahim Yar Khan',
    province: 'Punjab',
    areas: [
      'Model Town',
      'Abbasia Town',
      'Gulshan-e-Iqbal',
      'Satellite Town',
      'Shahi Road',
      'Airport Road',
      'Trust Colony',
      'Khanpur Road',
    ],
  },
  {
    name: 'Sahiwal',
    province: 'Punjab',
    areas: [
      'Farid Town',
      'Fateh Sher Colony',
      'Shadman Town',
      'Civil Lines',
      'High Street',
      'Jahaz Ground',
      'Palm View',
      'Madina Colony',
    ],
  },
  {
    name: 'Wah Cantt & Taxila',
    province: 'Punjab',
    areas: [
      'The Mall',
      'Lalarukh',
      'Officers Colony',
      'Basti',
      'New City Phase 1',
      'New City Phase 2',
      'Aslam Market',
      'HMC Taxila',
      'UET Taxila Road',
    ],
  },
  {
    name: 'Mirpur (AJK)',
    province: 'AJK',
    areas: [
      'Sector F-1',
      'Sector F-2',
      'Sector F-3',
      'Sector D-4',
      'Sector C-1',
      'Allama Iqbal Road',
      'New Mirpur City',
      'Chakswari',
    ],
  },
  {
    name: 'Muzaffarabad',
    province: 'AJK',
    areas: [
      'Chattar',
      'Upper Adda',
      'Lower Plate',
      'Jalalabad',
      'Domel',
      'Chehla Bandi',
      'Gojra',
      'Ghari Pan',
    ],
  },
  {
    name: 'Larkana',
    province: 'Sindh',
    areas: [
      'Sachhal Colony',
      'Sheikh Zayed Colony',
      'Civil Lines',
      'Wagan Road',
      'Station Road',
      'Nazar Mohalla',
      'Chandka Road',
    ],
  },
  {
    name: 'Jamshoro',
    province: 'Sindh',
    areas: [
      'Sindh University Colony',
      'MUET Colony',
      'LUMHS Colony',
      'Phase 1 & Phase 2',
      'Jamshoro Phatak',
      'Al-Manzar',
    ],
  },
  {
    name: 'Kasur',
    province: 'Punjab',
    areas: [
      'Shahbaz Khan Road',
      'Steel Bagh',
      'Raiwind Road',
      'Ferozepur Road',
      'Model Town',
      'Nizam Pura',
    ],
  },
  {
    name: 'Okara',
    province: 'Punjab',
    areas: [
      'Okara Cantt',
      'Faisal Colony',
      'Ameen Park',
      'Depalpur Road',
      'Faisalabad Road',
      'Gohad Pur',
      'Jawad Avenue',
    ],
  },
  {
    name: 'Jhelum',
    province: 'Punjab',
    areas: [
      'Citi Housing Jhelum',
      'Jhelum Cantt',
      'Civil Lines',
      'Jada',
      'Machine Mohalla',
      'Bilal Town',
      'Kala Gujran',
    ],
  },
  {
    name: 'Swat (Mingora)',
    province: 'KPK',
    areas: [
      'Mingora City',
      'Saidu Sharif',
      'Kanju Township',
      'Qambar',
      'Rahimabad',
      'Fizagat',
      'Gulkada',
    ],
  },
  {
    name: 'Dera Ismail Khan',
    province: 'KPK',
    areas: [
      'Sheikh Yousaf Town',
      'Cantt',
      'Circular Road',
      'University Road',
      'Indus View',
      'Commissionery Bazar',
      'Qureshi Mor',
    ],
  },
  {
    name: 'Gilgit',
    province: 'GB',
    areas: [
      'Jutial',
      'Danyore',
      'Zulfiqarabad',
      'Nagaral',
      'Sonikote',
      'River View Road',
      'Konodas',
    ],
  },
  {
    name: 'Gwadar',
    province: 'Balochistan',
    areas: [
      'New Town',
      'Sanghar Housing',
      'Marine Drive',
      'Airport Road',
      'Jinnah Avenue',
      'Mulla Band',
    ],
  },
] as const;

export const PAKISTAN_CITY_NAMES: readonly string[] = PAKISTAN_CITIES.map((c) => c.name);

const CITY_MAP = new Map<string, PakistanCity>(
  PAKISTAN_CITIES.map((c) => [c.name.toLowerCase(), c])
);

const AREA_ALIASES: Record<string, string> = {
  gulshan: 'Karachi',
  johar: 'Karachi',
  'north nazimabad': 'Karachi',
  clifton: 'Karachi',
  'gulshan-e-iqbal': 'Karachi',
  'gulistan-e-johar': 'Karachi',
  'university road': 'Karachi',
  pechs: 'Karachi',
  bahadurabad: 'Karachi',
  karsaz: 'Karachi',
  malir: 'Karachi',
  korangi: 'Karachi',
  'federal b area': 'Karachi',
  'scheme 33': 'Karachi',
  'johar town': 'Lahore',
  'wapda town': 'Lahore',
  'garden town': 'Lahore',
  'faisal town': 'Lahore',
  'allama iqbal town': 'Lahore',
  'cavalry ground': 'Lahore',
  hayatabad: 'Peshawar',
  'university town': 'Peshawar',
  latifabad: 'Hyderabad',
  qasimabad: 'Hyderabad',
  gulgasht: 'Multan',
  'bosan road': 'Multan',
  'blue area': 'Islamabad',
  'chaklala': 'Rawalpindi',
  shamsabad: 'Rawalpindi',
  'madina town': 'Faisalabad',
  'peoples colony': 'Faisalabad',
  'sariab road': 'Quetta',
  'samungli road': 'Quetta',
};

export function getAreasForCity(cityName: string): readonly string[] {
  return CITY_MAP.get(cityName.trim().toLowerCase())?.areas || [];
}

export function inferPakistanCity(area: string, savedCity?: string): string {
  const cleanSaved = (savedCity || '').trim();
  if (cleanSaved) {
    const exact = CITY_MAP.get(cleanSaved.toLowerCase());
    if (exact) return exact.name;
    return cleanSaved;
  }
  const lower = (area || '').trim().toLowerCase();
  if (!lower) return '';
  const directCity = CITY_MAP.get(lower);
  if (directCity) return directCity.name;
  for (const [alias, city] of Object.entries(AREA_ALIASES)) {
    if (lower === alias || lower.includes(alias)) return city;
  }
  for (const city of PAKISTAN_CITIES) {
    if (lower.includes(city.name.toLowerCase().split(' ')[0])) {
      return city.name;
    }
    if (city.areas.some((a) => a.toLowerCase() === lower)) {
      return city.name;
    }
  }
  return '';
}

export const ACCOMMODATION_RENT_RANGES = [
  'Around PKR 6,000 – 10,000 / mo',
  'Around PKR 10,000 – 15,000 / mo',
  'Around PKR 15,000 – 20,000 / mo',
  'Around PKR 20,000 – 25,000 / mo',
  'Around PKR 25,000 – 35,000 / mo',
  'Around PKR 35,000 – 50,000 / mo',
  'Around PKR 50,000 – 75,000 / mo',
  'Around PKR 75,000 – 100,000 / mo',
  'Around PKR 100,000+ / mo',
] as const;

const RENT_RANGE_SET = new Set<string>(ACCOMMODATION_RENT_RANGES);

export function formatAroundPkrRent(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (RENT_RANGE_SET.has(trimmed)) return trimmed;
  if (/^around\s+pkr\b/i.test(trimmed)) return trimmed;

  const numbers = (trimmed.match(/\d[\d,]*/g) || [])
    .map((n) => Number.parseInt(n.replaceAll(',', ''), 10))
    .filter((n) => Number.isFinite(n) && n > 0);

  if (numbers.length === 0) {
    return `Around PKR (${trimmed})`;
  }
  const value = numbers.length >= 2 ? Math.round((numbers[0] + numbers[1]) / 2) : numbers[0];
  if (value <= 10000) return ACCOMMODATION_RENT_RANGES[0];
  if (value <= 15000) return ACCOMMODATION_RENT_RANGES[1];
  if (value <= 20000) return ACCOMMODATION_RENT_RANGES[2];
  if (value <= 25000) return ACCOMMODATION_RENT_RANGES[3];
  if (value <= 35000) return ACCOMMODATION_RENT_RANGES[4];
  if (value <= 50000) return ACCOMMODATION_RENT_RANGES[5];
  if (value <= 75000) return ACCOMMODATION_RENT_RANGES[6];
  if (value <= 100000) return ACCOMMODATION_RENT_RANGES[7];
  return ACCOMMODATION_RENT_RANGES[8];
}
