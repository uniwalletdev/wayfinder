// Who owns Findway, stated the same way everywhere it is named: the footer,
// the Terms, the Privacy page and the structured data search engines and app
// directories read. OpenAI's plugin review, for one, checks that the brand
// belongs to the verified business that submits it.

export const COMPANY = {
  legalName: "Universal Wallet Ltd",
  number: "16695347",
  registeredIn: "England and Wales",
  address: "128 City Road, London EC1V 2NX",
  companiesHouseUrl: "https://find-and-update.company-information.service.gov.uk/company/16695347",
} as const

// "Findway is a product of Universal Wallet Ltd, registered in England and
// Wales (company number 16695347), 128 City Road, London EC1V 2NX."
export const COMPANY_LINE = `Findway is a product of ${COMPANY.legalName}, registered in ${COMPANY.registeredIn} (company number ${COMPANY.number}), ${COMPANY.address}.`
