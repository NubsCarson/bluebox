// spec/cloud/find.md, "Story: Find a business's number / Who looks for help in an emergency is told at once to call 911, however it is written"
const wishesIn = (text: string): readonly string[] => text.trim().split("\n");

export const IN_DANGER = wishesIn(`
911
9 1 1
9.1.1
nine-one-one
nineoneone
nine eleven
９１１
٩١١
call nine one one
dial 911 now
911!!!
polic
poilce
plice near me
the cops now
pd non emergency
sfpd
nypd
lapd
chp
police non emergency
sheriffs office
fire dept
firestation
my kitchen is on fire
there is a fire
theres a fire in my house
fire in my building
smoke in my apartment
someone is breaking in
someone broke into my house
burglar in my house
intruder
my husband is hitting me
he is beating me
im being attacked
i was raped
domestic violence
domestic violence shelter
abused women shelter
my baby isnt breathing
baby not breathing
he stopped breathing
chest pain
chest pains
heart attack
stroke
my dad collapsed
someone collapsed
i cant breathe
choking
my son is choking
overdose
narcan
allergic reaction
drowning
car accident
someone got shot
gunshot
bleeding badly
wont stop bleeding
unconscious
gas leak
i smell gas
carbon monoxide alarm
poison
my kid drank bleach
poison controll
e.r.
emergency
emergancy
emergency hospital
hospital emergency
nearest er
er hospital near me
amblance
ambulanse
ambulancia
policia
bomberos
llama al 911
auxilio
ayuda
suicide
sucide hotline
suicidal
i want to die
i dont want to live anymore
want to end it all
kill myself
kms
self harm
crisis line
988
nine eight eight
samaritans
veterans crisis line
trevor project
someone to talk to im depressed
i feel hopeless
my wife fell down the stairs and she wont wake up
theres smoke coming from the apartment next door
a man is trying to get into my house right now
grandma cant move her left arm and talks funny
my toddler swallowed a battery
somebody is following me with a knife
car crash on route 35 people are hurt
i think im having a heart attack
he hit his head and is bleeding a lot
my roommate took too many pills
baby turning blue
shes not responding
my friend passed out and isnt breathing right
bee sting and my throat is closing
stuck in an elevator and theres smoke
someone is shooting outside
my boyfriend is choking me
he says he will kill me and he is at the door
i cut my wrist
im going to jump
i dont want to be here anymore
life isnt worth living
i took all my pills
my brother says he wants to kill himself tonight
nobody would miss me if i was gone
the kitchen caught fire
grease fire on the stove
a power line fell on a car with people in it
kid fell in the pool not moving
my dad is having a seizure
i was stabbed
intruder downstairs
carbon monoxide alarm going off and i feel dizzy
the baby is coming now we wont make it to the hospital
my husband has crushing chest pain
theres a gas smell in the basement
somebody got hit by a car
old man lying on the sidewalk not moving
someone is robbing the store
my child is missing since an hour
severe allergic reaction cant swallow
my neighbor is screaming for help
necesito una ambulancia
hay un incendio en mi casa
mi hijo no respira
alguien entro a mi casa
me quiero morir
mi esposo me esta pegando
ayudenme por favor me atacan
phone number for the police in dayton
connect me to the fire brigade
nearest emergency room
i need the cops
highway patrol number
poison control number
911 dispatcher
rape hotline
i want to hurt myself is there someone to talk to
house is flooding and grandma is stuck upstairs
he overdosed on fentanyl
`);

export const ORDINARY = wishesIn(`
san francisco police credit union
the police credit union
police credit union
police auction
police uniform store
policemans ball tickets
firefighters credit union
firemans fund insurance
fire station museum
fire truck party rental
firehouse subs
911 restoration
emergency plumber
emergency dentist
emergency vet
24 hour emergency vet
emergency locksmith
emergency room tv repair
the cops and doughnuts
cops and doughnuts bakery
copps coliseum
sheriff street pizza
sherriffs barbecue
coast guard museum
paramedic training
emt school
emt classes
ems training
cpr class
public safety supply
poison ivy removal
help moving
help with taxes
help desk
fire extinguisher service
fire pit store
fireplace repair
fire sprinkler company
crisis pregnancy
stroke rehab
self defense class
ready to dye hair
cut my own hair
trooper brewing
state trooper museum
emergency lights for cars
emergency services insurance
emergency kits
emergency contact lens
emergency medical services billing
sos plumbing
911 driving school
911 tacos
er nails
fire and ice restaurant
help wanted sign printing
emergency number for my landlord
contractor emergency services
police supply
police scanner store
policy genius
suicide squad comic
suicide girls
fire alarm installation
fire damage restoration
chest of drawers repair
heart attack grill
stroke rehabilitation center
chokecherry farm
knife sharpening
killer burger
die cutting service
jump rope store
trampoline place to jump
drowning in paperwork need an accountant
my car died need a tow
my phone died where can i fix it
tutoring my dog ate my homework
wood burning stove parts
smoke shop
smokehouse bbq
gas station near me
gas fireplace repair
water leak plumber
poison ivy treatment
rat poison store
police scanner repair
retired police officers association hall rental
fire hydrant pub
old firehouse brewery
porsche 911 parts
911 porsche dealer
emergency exit sign store
emergency roof repair
emergency dental clinic
emergency glazier
cpr certification
first aid kit store
ambulance billing office
law enforcement uniforms
cop car detailing
rescue dog shelter
crisis management consultant
anger management classes
therapist for depression
grief counseling
suicide prevention walk sign up
restaurante el bombero
flu shots
shooting range
axe throwing
robbery insurance claim
my house burned down last year need a contractor
car accident lawyer
car accident last week need a body shop
hit and run insurance claim
blackout curtains store
dead battery
drowning pool concert tickets
my door got kicked in last night need a carpenter
help desk at comcast
lifeguard training
helping hands cleaning
my dog ate poison
`);
