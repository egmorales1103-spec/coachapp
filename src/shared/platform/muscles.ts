export const MUSCLE_GROUPS = [
  { id: 'chest', name: 'Pecho' },
  { id: 'back', name: 'Espalda' },
  { id: 'shoulders', name: 'Hombros' },
  { id: 'arms', name: 'Brazos' },
  { id: 'core', name: 'Abdomen' },
  { id: 'legs', name: 'Piernas y glúteos' },
] as const;

export type MuscleGroupId = (typeof MUSCLE_GROUPS)[number]['id'];
export type BodySide = 'front' | 'back';

interface MuscleDefinition {
  id: string;
  name: string;
  group: MuscleGroupId;
  side: BodySide;
  action: string;
}

export const MUSCLES = [
  {
    id: 'pectoralis-major',
    name: 'Pectoral mayor',
    group: 'chest',
    side: 'front',
    action: 'Lleva el brazo hacia adelante y hacia el centro del cuerpo.',
  },
  {
    id: 'serratus-anterior',
    name: 'Serrato anterior',
    group: 'chest',
    side: 'front',
    action: 'Mantiene la escápula pegada a las costillas y la adelanta al empujar.',
  },
  {
    id: 'trapezius-upper',
    name: 'Trapecio superior',
    group: 'back',
    side: 'back',
    action: 'Eleva los hombros y ayuda a girar la escápula al subir los brazos.',
  },
  {
    id: 'trapezius-middle',
    name: 'Trapecio medio',
    group: 'back',
    side: 'back',
    action: 'Junta las escápulas.',
  },
  {
    id: 'trapezius-lower',
    name: 'Trapecio inferior',
    group: 'back',
    side: 'back',
    action: 'Baja las escápulas y las estabiliza con los brazos arriba.',
  },
  {
    id: 'rhomboids',
    name: 'Romboides',
    group: 'back',
    side: 'back',
    action: 'Acercan las escápulas a la columna.',
  },
  {
    id: 'latissimus-dorsi',
    name: 'Dorsal ancho',
    group: 'back',
    side: 'back',
    action: 'Baja el brazo y lo lleva hacia atrás.',
  },
  {
    id: 'teres-major',
    name: 'Redondo mayor',
    group: 'back',
    side: 'back',
    action: 'Ayuda al dorsal a bajar el brazo y llevarlo hacia atrás.',
  },
  {
    id: 'infraspinatus',
    name: 'Infraespinoso',
    group: 'back',
    side: 'back',
    action: 'Gira el brazo hacia afuera y estabiliza el hombro.',
  },
  {
    id: 'erector-spinae',
    name: 'Erectores de la columna',
    group: 'back',
    side: 'back',
    action: 'Extienden la espalda y la mantienen firme.',
  },
  {
    id: 'deltoid-anterior',
    name: 'Deltoides anterior',
    group: 'shoulders',
    side: 'front',
    action: 'Sube el brazo hacia adelante.',
  },
  {
    id: 'deltoid-lateral',
    name: 'Deltoides lateral',
    group: 'shoulders',
    side: 'front',
    action: 'Sube el brazo hacia el costado.',
  },
  {
    id: 'deltoid-posterior',
    name: 'Deltoides posterior',
    group: 'shoulders',
    side: 'back',
    action: 'Lleva el brazo hacia atrás.',
  },
  {
    id: 'biceps-brachii',
    name: 'Bíceps braquial',
    group: 'arms',
    side: 'front',
    action: 'Dobla el codo y gira la palma hacia arriba.',
  },
  {
    id: 'brachialis',
    name: 'Braquial',
    group: 'arms',
    side: 'front',
    action: 'Dobla el codo, sin importar cómo esté la mano.',
  },
  {
    id: 'brachioradialis',
    name: 'Braquiorradial',
    group: 'arms',
    side: 'front',
    action: 'Ayuda a doblar el codo, sobre todo con agarre neutro.',
  },
  {
    id: 'triceps-brachii',
    name: 'Tríceps braquial',
    group: 'arms',
    side: 'back',
    action: 'Estira el codo.',
  },
  {
    id: 'forearm-flexors',
    name: 'Flexores del antebrazo',
    group: 'arms',
    side: 'front',
    action: 'Cierran la mano y doblan la muñeca.',
  },
  {
    id: 'forearm-extensors',
    name: 'Extensores del antebrazo',
    group: 'arms',
    side: 'back',
    action: 'Abren la mano y estabilizan la muñeca.',
  },
  {
    id: 'rectus-abdominis',
    name: 'Recto abdominal',
    group: 'core',
    side: 'front',
    action: 'Flexiona el tronco y frena el arqueo de la espalda baja.',
  },
  {
    id: 'obliques',
    name: 'Oblicuos',
    group: 'core',
    side: 'front',
    action: 'Giran e inclinan el tronco, y lo estabilizan.',
  },
  {
    id: 'gluteus-maximus',
    name: 'Glúteo mayor',
    group: 'legs',
    side: 'back',
    action: 'Extiende la cadera.',
  },
  {
    id: 'gluteus-medius',
    name: 'Glúteo medio',
    group: 'legs',
    side: 'back',
    action: 'Separa la pierna y mantiene nivelada la pelvis.',
  },
  {
    id: 'quadriceps',
    name: 'Cuádriceps',
    group: 'legs',
    side: 'front',
    action: 'Estira la rodilla.',
  },
  {
    id: 'adductors',
    name: 'Aductores',
    group: 'legs',
    side: 'front',
    action: 'Acercan la pierna al centro y ayudan a extender la cadera.',
  },
  {
    id: 'hamstrings',
    name: 'Isquiotibiales',
    group: 'legs',
    side: 'back',
    action: 'Doblan la rodilla y extienden la cadera.',
  },
  {
    id: 'gastrocnemius',
    name: 'Gastrocnemio',
    group: 'legs',
    side: 'back',
    action: 'Sube el talón con la rodilla estirada.',
  },
  {
    id: 'soleus',
    name: 'Sóleo',
    group: 'legs',
    side: 'back',
    action: 'Sube el talón, sobre todo con la rodilla doblada.',
  },
  {
    id: 'tibialis-anterior',
    name: 'Tibial anterior',
    group: 'legs',
    side: 'front',
    action: 'Levanta la punta del pie.',
  },
] as const satisfies readonly MuscleDefinition[];

export type MuscleId = (typeof MUSCLES)[number]['id'];
export type Muscle = MuscleDefinition & { id: MuscleId };

const musclesById = new Map<string, Muscle>(MUSCLES.map((muscle) => [muscle.id, muscle]));

export const findMuscle = (id: string): Muscle | undefined => musclesById.get(id);
