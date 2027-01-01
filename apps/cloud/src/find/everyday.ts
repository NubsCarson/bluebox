const KINDS = `cab,taxicab,taxi cab: taxi
cinema,movie,movies: movie theater, drive in theater, cinema
cleaner,cleaners: cleaning, dry cleaning
dry cleaner,dry cleaners: dry cleaning, laundry
house cleaner,house cleaning,cleaning lady,maid,maid service,housekeeper: home cleaning, house cleaning, maid
carpet cleaner,carpet cleaning: carpet cleaning
laundromat,washateria,coin laundry: laundromat
laundry: laundry, laundromat
chevy: chevrolet
vw: volkswagen
dentist,teeth cleaning,tooth doctor,toothache: dental, dentist
kids dentist,childrens dentist,pediatric dentist: pediatric dentist, dental, dentist
braces,orthodontist,invisalign: orthodontics, orthodontist
endodontist,root canal: endodontics, endodontist
oral surgeon,wisdom teeth: oral maxillofacial, oral surgery
doctor,doctors,physician,md: doctors office, family practice, internal medicine, primary care
family doctor,primary care doctor,general doctor,regular doctor: family practice, doctors office, primary care, internal medicine
pediatrician,kids doctor,childrens doctor,baby doctor,child doctor: pediatric, pediatrician, pediatrics
eye doctor,eye exam,optometrist,optician: optometry, eye care, ophthalmology, eyewear
ophthalmologist,eye surgeon: ophthalmology
glasses,eyeglasses: eyewear, optometry, optical
skin doctor,dermatologist: dermatology
foot doctor,podiatrist: podiatry, foot
heart doctor,cardiologist: cardiology, heart
womens doctor,gynecologist,obgyn,ob gyn,gyno: obstetrics, gynecology
ear doctor,ent,ear nose throat: ear nose
audiologist,hearing aid,hearing aids,hearing test: audiology, hearing
bone doctor,orthopedist: orthopedic, orthopedics
allergist,allergy doctor: allergy
neurologist: neurology
urologist: urology
oncologist,cancer doctor: oncology
gastroenterologist,stomach doctor: gastroenterology
endocrinologist: endocrinology
rheumatologist: rheumatology
pulmonologist,lung doctor: pulmonology
nephrologist,kidney doctor: nephrology
plastic surgeon: plastic reconstructive, plastic surgery
midwife,doula: midwifery, midwife, doula
nutritionist,dietitian,dietician: nutrition, dietitian
acupuncturist,acupuncture: acupuncture
massage,masseuse,massage therapist: massage
chiropractor: chiropractic
therapist,counselor,shrink,psychologist: counseling, psychology, psychotherapy, mental health, behavioral
marriage counselor,couples therapy: marriage relationship, counseling
psychiatrist: psychiatry
physical therapist: physical therapy
speech therapist: speech therapy
drugstore,drug store,pharmacy,farmacy,farmasy: pharmacy, drugstore
urgent care,walk clinic: urgent care, medical clinic
vet,vets,veterinarian,animal hospital,animal doctor,pet doctor,dog doctor,cat doctor: veterinarian, veterinary, animal hospital
emergency vet,emergency animal hospital: emergency pet hospital, veterinary emergency, animal hospital
groomer,dog groomer,pet grooming,dog grooming: pet groomer, grooming
kennel,dog boarding,cat boarding: boarding, kennel
dog walker,dog walking,pet sitter,dog sitter,cat sitter: dog walker, pet sitting
dog trainer,puppy training: dog trainer, pet training
garage,mechanic,car repair,auto repair,auto shop,car shop,car mechanic,auto mechanic: automotive repair, automotive service, auto repair
oil change: oil change, automotive repair, lube
brakes,brake shop: brake service, automotive repair
body shop,auto body,collision: auto body
tire,tires,tire place: tire
muffler: muffler, automotive repair
smog check,smog test,emissions test,car inspection: emissions inspection, smog
windshield,windshield repair,auto glass: windshield, auto glass
car wash: car wash
detailing,car detailing: auto detailing
car dealer,car dealership,car lot,dealership,cars: auto dealer
used cars,used car lot: used auto dealer
car rental,rent a car,rental car,rental cars,car hire: car rental
truck rental,moving truck: truck rental
tow,tow truck,towing: towing
gas,gas station,petrol station: gas station, fueling station
ev charging,charging station: ev charging
hairdresser,haircut,hair cut,hair place,hair stylist,hair: hair salon, beauty salon, barber
barber,barbershop,barber shop: barber
nails,nail place,manicure,pedicure: nail salon, nails
eyebrows,eyebrow threading,threading,brows: eyebrow, threading, brow, waxing
lashes,eyelashes: eyelash, lash
waxing,wax: waxing, hair removal
tattoo,tattoos,tattoo artist: tattoo
tanning: tanning
inn,motel: hotel, motel, inn
hotel: hotel, resort, motel
stay: hotel, lodging
lawyer,attorney: attorney, law, legal
divorce lawyer,family lawyer: divorce
immigration lawyer,immigration attorney: immigration
personal injury lawyer,car accident lawyer,injury lawyer: personal injury
criminal lawyer,defense lawyer: criminal defense
estate planning,wills,will lawyer: estate planning, wills
bankruptcy lawyer: bankruptcy
accountant,cpa: accountant, accounting, tax service
taxes,tax guy,tax place,tax prep,tax preparer: tax
realtor,real estate agent: real estate
insurance guy,insurance agent: insurance
plumber,plumbing,plummer,plumer: plumber, plumbing
electrician: electrician, electrical, electric
roofer,roof repair: roofing
painter: painting, painter
handyman: handyman
carpenter: carpenter, carpentry
contractor: contractor, construction
mover,movers: mover, moving
locksmith,lock smith,locked out,key copy,keys made,spare key,key cutting: locksmith
exterminator,pest control,bug guy,bug spray: pest control
ac,ac repair,air conditioning,air conditioner,furnace,furnace repair,heating,heating cooling,heater repair: hvac, heating, air conditioning
appliance repair,washer repair,dryer repair,fridge repair,refrigerator repair,dishwasher repair,oven repair: appliance repair
tv repair,television repair: tv repair, electronics repair, appliance repair
window repair,glass repair,glazier: window, glass, glazier, windows installation
garage door,garage door repair: garage door
flooring: flooring
landscaper,lawn mowing,lawn care,yard work: landscaping, lawn, gardener
snow plow,snow plowing,snow removal,snow shoveling: snow removal, landscaping
tree guy,tree removal,tree trimming: tree
junk removal,trash pickup,garbage: junk, garbage, waste
storage,storage unit,storage units,self storage: storage
supermarket,groceries,food store,grocery,grocery store: grocery, supermarket
bodega,corner store,convenience store: convenience store, grocery store, deli
hardware,hardware store: hardware, building supply
butcher,meat market: butcher
liquor,liquor store,booze,wine store,beer store: beer wine spirits, liquor
weed,weed store,dispensary: cannabis dispensary, dispensary
vape,vape shop,smoke shop: tobacco, vape, smoke
restaurant,food,eat,dinner,lunch,resturaunt,restaraunt,restraunt: restaurant, diner, eatery
pizza,pizzeria,pizza place: pizza, pizzeria
burger,burgers,hamburger,hamburgers: burger, hamburger
taco,tacos: taco, mexican
burrito,burritos: burrito, mexican
mexican food: mexican
chinese,chinese food,chinese takeout: chinese
thai food: thai
indian food: indian
italian food: italian
korean food: korean
vietnamese food,pho: vietnamese, pho
sushi: sushi, japanese
ramen: ramen
dim sum: dim sum
boba,bubble tea: bubble tea, boba
bbq,barbeque,barbecue,bar bq,bar que,barbque: barbecue, bbq
wings,chicken wings: chicken, wings
fried chicken,hot chicken: chicken
steak,steakhouse,steak house: steakhouse, steak
sandwich,sandwiches,subs: sandwich, delicatessen, sub
deli: deli, delicatessen
breakfast,brunch,pancakes: breakfast, brunch, pancake, diner
coffee,cafe: coffee, cafe
bagel,bagels: bagel
ice cream,icecream: ice cream, frozen yogurt
donut,donuts,doughnut,doughnuts: donut, donuts, doughnut
bakery,cake,cakes,birthday cake,wedding cake,wedding cakes: bakery, cakes, cupcake
caterer,catering: caterer, catering
bar,pub,tavern: bar, pub, tavern
club,nightclub,night club: dance club, night club, nightclub
florist,flowers,flower shop: florist, floral, flower shop
jeweler: jewelry
watch repair: watch repair, watch store, jewelry
shoe repair,cobbler: shoe repair
gym,workout,work out,fitness: gym, fitness
personal trainer: fitness trainer, personal training
yoga: yoga
swim,swimming,swim lessons,swimming lessons,swim class,swim school,swimming pool: swimming pool, swim, aquatic
karate,taekwondo,judo,jiu jitsu,kung fu,martial arts: martial arts, karate
dance class,dance classes,dance lessons,dance school: dance studio, dance
piano lessons,guitar lessons,music lessons,piano teacher,guitar teacher,violin lessons,singing lessons: music school, music lessons, piano, guitar
driving lessons,driving school: driving school
tutor,tutoring,math tutor: tutoring, tutor
tailor,alterations,seamstress: sewing, alterations, tailor
upholstery: reupholstery, upholstery
picture framing,frame shop: framing
ski rental,snowboard rental,ski shop: ski, snowboard
print shop,printing,copies,copy place: printing, printer, print
passport photo,passport photos: passport, photo
photographer: photography, photographer
computer repair,laptop repair,pc repair,macbook repair,mac repair: computer repair, computer
phone repair,screen repair,phone screen repair,iphone repair,iphone screen repair,cell phone repair,cracked screen: mobile phone repair, phone repair, iphone repair
phone store,cell phone store,phone: mobile phone, cell phone, phone
book store,bookstore: bookstore, books
bike shop,bicycle shop,bike store,bike repair: bike, bicycle
thrift store,thrift shop,2nd hand store,2nd hand: second hand, thrift
daycare,day care,babysitter,child care,childcare,nanny: day care, child care, preschool
nursing home,old folks home,retirement home: retirement home, nursing, assisted living
home care,caregiver: home health care, home care
funeral home: funeral
wedding venue,party venue,event space,banquet hall,venue: event venue, wedding, banquet
party supplies: party supply
church: church, worship
mosque: muslim, mosque
synagogue: jewish, synagogue
dmv,bmv: motor vehicles, bmv, dmv
post office,usps,mail: post office, postal service
city hall,town hall: city hall, town hall
court,courthouse: courthouse, court
bus,bus station: bus station, bus, transit
movie theater: movie theater, drive in theater, cinema
dress shop,wedding dress: bridal
notary,notary public: notary
bank: bank
atm: atm
wifi,internet: internet
bofa: bank america
mcds,mickey ds,micky ds,macdonalds,mac donalds: mcdonalds
bk: burger king
dq: dairy queen
kfc: kfc, kentucky fried
moma: moma, museum modern art`;

const SPANISH = `dentista: dentist
ortodoncista: orthodontist
medico,doctora: doctor
pediatra,medico para ninos,doctor para ninos: pediatrician
ginecologo,ginecologa: gynecologist
psicologo,psicologa,terapeuta: therapist
quiropractico: chiropractor
optometrista,oculista,optica,lentes: eye doctor
clinica: urgent care
hospital general: hospital
farmacia: pharmacy
veterinario,veterinaria: vet
plomero,plomeria,fontanero: plumber
electricista: electrician
cerrajero,cerrajeria: locksmith
mecanico,taller mecanico,taller,taller de carros: mechanic
llantas,llantera,llanteria: tires
grua,gruas: towing
lavado de autos,lavado de carros,autolavado: car wash
renta de carros,renta de autos: car rental
gasolinera: gas station
abogado,abogada: lawyer
abogado de inmigracion,abogada de inmigracion: immigration lawyer
abogado de divorcio: divorce lawyer
notario: notary
contador,contadora,impuestos: accountant
seguros,aseguranza,seguro de auto: insurance agent
bienes raices: realtor
peluqueria,peluquero,peluquera,corte de pelo,estetica,salon de belleza: haircut
barberia,barbero: barber
unas,salon de unas: nails
masaje,masajes: massage
gimnasio: gym
restaurante,comida: restaurant
restaurante mexicano,comida mexicana: mexican food
restaurante chino,comida china: chinese food
pizzeria italiana: pizza
taqueria: tacos
cafeteria: cafe
panaderia,pasteleria,reposteria: bakery
carniceria: butcher
heladeria: ice cream
supermercado,mercado,tienda de comida: supermarket
licoreria: liquor store
ferreteria: hardware store
floreria,flores: florist
zapateria: shoe store
joyeria: jeweler
muebleria: furniture store
libreria: book store
lavanderia: laundromat
tintoreria: dry cleaner
jardinero,jardineria: landscaper
pintor: painter
carpintero: carpenter
techador,techos: roofer
albanil,contratista: contractor
limpieza de casas,limpieza: house cleaning
mudanza,mudanzas: movers
fumigador,fumigacion: pest control
guarderia,ninera: daycare
escuela de manejo: driving school
clases de natacion,natacion: swim lessons
clases de ingles: language school
iglesia: church
biblioteca: library
banco: bank
correo,oficina de correos: post office
hoteles: hotel
cine: cinema`;

/** @throws {never} */
function linesOf(list: string): readonly (readonly [names: readonly string[], kinds: readonly string[]])[] {
  return list.split("\n").map((line) => {
    const [names = "", kinds = ""] = line.split(":");
    return [names.split(",").map((name) => name.trim()), kinds.split(",").map((kind) => kind.trim())] as const;
  });
}

const ENGLISH: ReadonlyMap<string, readonly string[]> = new Map(linesOf(KINDS).flatMap(([names, kinds]) => names.map((name) => [name, kinds] as const)));

// spec/cloud/find.md, "Story: Find a business's number / A place is understood however it is written, and the person's own state comes first"
export const SPANISH_KINDS: ReadonlyMap<string, readonly string[]> = new Map(
  linesOf(SPANISH).flatMap(([names, [kind = ""] = []]) =>
    names.flatMap((name) => [name, name.replace(/ de /g, " ")]).map((name) => [name, [...new Set([...(ENGLISH.get(kind) ?? [kind]), kind])]] as const),
  ),
);
export const EVERYDAY: ReadonlyMap<string, readonly string[]> = new Map([...SPANISH_KINDS, ...ENGLISH]);
