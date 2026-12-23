import type { MuscleId } from './muscles';

export const EQUIPMENT = [
  { id: 'bodyweight', name: 'Peso corporal' },
  { id: 'barbell', name: 'Barra' },
  { id: 'dumbbell', name: 'Mancuernas' },
  { id: 'bench', name: 'Banco' },
  { id: 'pullup-bar', name: 'Barra de dominadas' },
] as const;

export type EquipmentId = (typeof EQUIPMENT)[number]['id'];

export const EXERCISE_LEVELS = [
  { id: 'beginner', name: 'Inicial' },
  { id: 'intermediate', name: 'Intermedio' },
  { id: 'advanced', name: 'Avanzado' },
] as const;

export type ExerciseLevel = (typeof EXERCISE_LEVELS)[number]['id'];

export interface Exercise {
  id: string;
  name: string;
  equipment: readonly EquipmentId[];
  level: ExerciseLevel;
  primary: readonly MuscleId[];
  secondary: readonly MuscleId[];
  steps: readonly string[];
  mistakes: readonly string[];
}

export const EXERCISES: readonly Exercise[] = [
  {
    id: 'sentadilla-barra',
    name: 'Sentadilla con barra',
    equipment: ['barbell'],
    level: 'intermediate',
    primary: ['quadriceps', 'gluteus-maximus'],
    secondary: ['adductors', 'erector-spinae', 'hamstrings', 'soleus'],
    steps: [
      'Apoyá la barra sobre el trapecio y parate con los pies al ancho de los hombros, puntas apenas hacia afuera.',
      'Tomá aire, apretá el abdomen y bajá doblando cadera y rodillas a la vez.',
      'Bajá hasta que los muslos queden al menos paralelos al piso, con los talones apoyados.',
      'Empujá el piso con todo el pie y subí soltando el aire al final.',
    ],
    mistakes: [
      'Dejar que las rodillas se junten al subir.',
      'Despegar los talones del piso.',
      'Redondear la espalda baja en el fondo.',
    ],
  },
  {
    id: 'peso-muerto-rumano',
    name: 'Peso muerto rumano',
    equipment: ['barbell'],
    level: 'intermediate',
    primary: ['hamstrings', 'gluteus-maximus'],
    secondary: ['erector-spinae', 'adductors', 'forearm-flexors', 'latissimus-dorsi'],
    steps: [
      'Parate con la barra pegada a los muslos y las rodillas apenas flexionadas.',
      'Llevá la cadera hacia atrás y bajá la barra rozando las piernas.',
      'Bajá hasta sentir el estiramiento detrás del muslo, con la espalda recta.',
      'Llevá la cadera hacia adelante para volver arriba, sin echar el tronco hacia atrás.',
    ],
    mistakes: [
      'Doblar las rodillas como en una sentadilla.',
      'Alejar la barra de las piernas.',
      'Redondear la espalda para bajar más.',
    ],
  },
  {
    id: 'press-banca',
    name: 'Press de banca',
    equipment: ['barbell', 'bench'],
    level: 'intermediate',
    primary: ['pectoralis-major'],
    secondary: ['triceps-brachii', 'deltoid-anterior', 'serratus-anterior'],
    steps: [
      'Acostate con los ojos debajo de la barra, los pies firmes y las escápulas juntas.',
      'Agarrá la barra un poco más abierto que los hombros y sacala con los brazos estirados.',
      'Bajala con control hasta tocar la parte media del pecho, con los codos a unos 45 a 70 grados.',
      'Empujá hacia arriba y apenas hacia atrás hasta estirar los brazos.',
    ],
    mistakes: [
      'Rebotar la barra en el pecho.',
      'Abrir los codos a 90 grados.',
      'Despegar los glúteos del banco.',
    ],
  },
  {
    id: 'press-hombros-mancuernas',
    name: 'Press de hombros con mancuernas',
    equipment: ['dumbbell'],
    level: 'beginner',
    primary: ['deltoid-anterior', 'deltoid-lateral'],
    secondary: ['triceps-brachii', 'trapezius-upper', 'serratus-anterior'],
    steps: [
      'Parate firme con las mancuernas a la altura de los hombros y las palmas hacia adelante.',
      'Apretá abdomen y glúteos para no arquear la espalda.',
      'Empujá las mancuernas hacia arriba hasta casi juntarlas sobre la cabeza.',
      'Bajalas con control hasta la altura de las orejas.',
    ],
    mistakes: [
      'Arquear la espalda baja para ayudarse.',
      'Bajar solo hasta la mitad.',
      'Dejar las muñecas dobladas hacia atrás.',
    ],
  },
  {
    id: 'remo-barra',
    name: 'Remo inclinado con barra',
    equipment: ['barbell'],
    level: 'intermediate',
    primary: ['latissimus-dorsi', 'rhomboids', 'trapezius-middle'],
    secondary: [
      'deltoid-posterior',
      'biceps-brachii',
      'teres-major',
      'erector-spinae',
      'infraspinatus',
    ],
    steps: [
      'Agarrá la barra un poco más abierto que los hombros e inclinate desde la cadera, con la espalda recta.',
      'Dejá los brazos estirados y el abdomen firme.',
      'Llevá la barra hacia el ombligo juntando las escápulas.',
      'Bajala con control hasta estirar los brazos.',
    ],
    mistakes: [
      'Subir el tronco en cada repetición.',
      'Tirar con las muñecas y no con los codos.',
      'Redondear la espalda.',
    ],
  },
  {
    id: 'dominada',
    name: 'Dominada',
    equipment: ['pullup-bar'],
    level: 'advanced',
    primary: ['latissimus-dorsi'],
    secondary: [
      'biceps-brachii',
      'teres-major',
      'trapezius-lower',
      'rhomboids',
      'brachialis',
      'forearm-flexors',
    ],
    steps: [
      'Colgate de la barra con las palmas hacia adelante, un poco más abierto que los hombros.',
      'Bajá los hombros y apretá el abdomen antes de subir.',
      'Llevá los codos hacia las costillas hasta pasar la barbilla sobre la barra.',
      'Bajá con control hasta estirar los brazos.',
    ],
    mistakes: [
      'Balancear las piernas para tomar impulso.',
      'Subir los hombros hacia las orejas.',
      'Cortar el recorrido abajo.',
    ],
  },
  {
    id: 'curl-mancuernas',
    name: 'Curl con mancuernas',
    equipment: ['dumbbell'],
    level: 'beginner',
    primary: ['biceps-brachii'],
    secondary: ['brachialis', 'brachioradialis', 'forearm-flexors'],
    steps: [
      'Parate con las mancuernas a los lados y las palmas mirando apenas hacia adentro.',
      'Dejá los codos pegados al cuerpo y quietos.',
      'Doblá los codos girando las palmas hacia arriba, hasta llevar las mancuernas cerca de los hombros.',
      'Bajá despacio hasta estirar los brazos.',
    ],
    mistakes: [
      'Echar el tronco hacia atrás.',
      'Adelantar los codos al subir.',
      'Soltar el peso en la bajada.',
    ],
  },
  {
    id: 'press-frances',
    name: 'Press francés con barra',
    equipment: ['barbell', 'bench'],
    level: 'intermediate',
    primary: ['triceps-brachii'],
    secondary: ['forearm-extensors'],
    steps: [
      'Acostate en el banco y sostené la barra con los brazos estirados sobre el pecho.',
      'Agarrala al ancho de los hombros, con los codos apuntando hacia arriba.',
      'Doblá solo los codos hasta llevar la barra apenas detrás de la cabeza.',
      'Estirá los codos para volver, sin mover los brazos.',
    ],
    mistakes: [
      'Abrir los codos hacia afuera.',
      'Mover los hombros para ayudarse.',
      'Bajar la barra sin control hacia la cara.',
    ],
  },
  {
    id: 'elevacion-lateral',
    name: 'Elevación lateral',
    equipment: ['dumbbell'],
    level: 'beginner',
    primary: ['deltoid-lateral'],
    secondary: ['deltoid-anterior', 'trapezius-upper'],
    steps: [
      'Parate con las mancuernas a los lados y los codos apenas doblados.',
      'Subí los brazos hacia los costados hasta la altura de los hombros.',
      'Hacé una pausa corta arriba, sin encoger los hombros.',
      'Bajá despacio hasta el inicio.',
    ],
    mistakes: [
      'Usar impulso del cuerpo.',
      'Subir los hombros hacia las orejas.',
      'Pasar mucho de la altura de los hombros.',
    ],
  },
  {
    id: 'hip-thrust',
    name: 'Hip thrust con barra',
    equipment: ['barbell', 'bench'],
    level: 'intermediate',
    primary: ['gluteus-maximus'],
    secondary: ['hamstrings', 'adductors', 'quadriceps'],
    steps: [
      'Apoyá la parte alta de la espalda en el banco y la barra sobre la cadera.',
      'Plantá los pies al ancho de la cadera, con las rodillas dobladas.',
      'Subí la cadera hasta alinear hombros, cadera y rodillas.',
      'Apretá los glúteos un segundo y bajá con control.',
    ],
    mistakes: [
      'Arquear la espalda baja arriba.',
      'Empujar con la punta de los pies.',
      'Dejar los pies muy lejos o muy cerca.',
    ],
  },
  {
    id: 'abdominal-crunch',
    name: 'Abdominal corto',
    equipment: ['bodyweight'],
    level: 'beginner',
    primary: ['rectus-abdominis'],
    secondary: ['obliques'],
    steps: [
      'Acostate boca arriba con las rodillas dobladas y los pies apoyados.',
      'Estirá los brazos hacia las rodillas; si querés más dificultad, cruzalos sobre el pecho.',
      'Soltá el aire y despegá los hombros del piso, acercando las costillas a la cadera.',
      'Bajá despacio sin soltar el abdomen.',
    ],
    mistakes: [
      'Llevar la barbilla al pecho para subir.',
      'Subir todo el tronco con impulso.',
      'Aguantar la respiración.',
    ],
  },
  {
    id: 'elevacion-talones',
    name: 'Elevación de talones',
    equipment: ['dumbbell'],
    level: 'beginner',
    primary: ['gastrocnemius', 'soleus'],
    secondary: ['tibialis-anterior'],
    steps: [
      'Parate con los pies al ancho de la cadera y una mancuerna en cada mano.',
      'Subí los talones lo más alto que podás, con el peso sobre la base de los dedos.',
      'Hacé una pausa corta arriba.',
      'Bajá despacio hasta apoyar los talones.',
    ],
    mistakes: [
      'Rebotar abajo.',
      'Doblar las rodillas para ayudarse.',
      'Cargar el peso hacia el borde externo del pie.',
    ],
  },
  {
    id: 'zancada',
    name: 'Zancada con mancuernas',
    equipment: ['dumbbell'],
    level: 'intermediate',
    primary: ['quadriceps', 'gluteus-maximus'],
    secondary: ['gluteus-medius', 'hamstrings', 'adductors', 'soleus'],
    steps: [
      'Parate con una mancuerna en cada mano y un pie adelantado.',
      'Bajá en línea recta hasta que la rodilla de atrás quede cerca del piso.',
      'Dejá el peso sobre todo el pie de adelante y el tronco firme.',
      'Empujá con la pierna de adelante para subir. Después cambiá de lado.',
    ],
    mistakes: [
      'Dar un paso muy corto.',
      'Dejar que la rodilla se vaya hacia adentro.',
      'Inclinar el tronco para subir.',
    ],
  },
  {
    id: 'flexion',
    name: 'Flexión de brazos',
    equipment: ['bodyweight'],
    level: 'beginner',
    primary: ['pectoralis-major'],
    secondary: ['triceps-brachii', 'deltoid-anterior', 'serratus-anterior', 'rectus-abdominis'],
    steps: [
      'Apoyá las manos un poco más abiertas que los hombros y estirá el cuerpo en línea recta.',
      'Apretá abdomen y glúteos.',
      'Bajá el pecho hasta casi tocar el piso, con los codos en diagonal.',
      'Empujá el piso hasta estirar los brazos.',
    ],
    mistakes: ['Dejar caer la cadera.', 'Abrir los codos en cruz.', 'Adelantar la cabeza.'],
  },
];

const exercisesById = new Map(EXERCISES.map((exercise) => [exercise.id, exercise]));

export const findExercise = (id: string): Exercise | undefined => exercisesById.get(id);

export interface ExerciseFilter {
  muscle?: string | null;
  equipment?: string | null;
  level?: string | null;
}

const worksMuscle = (exercise: Exercise, muscle: string): boolean =>
  [...exercise.primary, ...exercise.secondary].some((id) => id === muscle);

const primaryFirst = (exercise: Exercise, muscle: string): number =>
  exercise.primary.some((id) => id === muscle) ? 0 : 1;

export function filterExercises({ muscle, equipment, level }: ExerciseFilter): Exercise[] {
  const matches = EXERCISES.filter(
    (exercise) =>
      (!muscle || worksMuscle(exercise, muscle)) &&
      (!equipment || exercise.equipment.some((id) => id === equipment)) &&
      (!level || exercise.level === level),
  );
  return muscle
    ? matches.sort((first, second) => primaryFirst(first, muscle) - primaryFirst(second, muscle))
    : matches;
}
