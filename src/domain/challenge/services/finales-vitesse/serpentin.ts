/**
 * Répartit une liste déjà triée (meilleur en tête) en serpentin :
 * 4 courses → 1, 8, 9 / 2, 7, 10 / 3, 6, 11 / 4, 5, 12.
 * Chaque course garde l'ordre de la liste (couloir 1 = meilleur rang).
 */
export function serpentin<T>(tries: T[], nbCourses: number): T[][] {
  const courses: T[][] = Array.from({ length: nbCourses }, () => []);
  tries.forEach((v, i) => {
    const position = i % nbCourses;
    const aller = Math.floor(i / nbCourses) % 2 === 0;
    courses[aller ? position : nbCourses - 1 - position].push(v);
  });
  return courses;
}
