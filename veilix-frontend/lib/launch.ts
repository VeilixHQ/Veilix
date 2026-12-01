export const LAUNCH_DAY = { fr: '1er février 2027', en: 'February 1, 2027' }
export const OPEN_DAY = { fr: '5 janvier 2027', en: 'January 5, 2027' }

export function startHref(signupOpen: boolean) {
  return signupOpen ? '/access?mode=new' : '/beta'
}
