export default function AssessmentServices() {
  return <>
    <section className="department-section" aria-labelledby="updated-tax-declaration-title">
      <h2 id="updated-tax-declaration-title">Securing Owner's Copy of Updated Tax Declaration</h2>
      <p className="department-prose">
        The new owner obtains an updated tax declaration when ownership of real property transfers.
        This updates the municipal government’s records and transfers real property taxation to the new owner.
      </p>

      <h3>Requirements</h3>
      <ul className="department-instructions">
        <li>Service Slip</li>
        <li>Deed of Conveyance (sale, inheritance, donation, etc.)</li>
        <li>Certificate of Real Property Tax Payment</li>
        <li>Transfer Tax Receipt</li>
        <li>Clearance from the Bureau of Internal Revenue, especially regarding payment of Capital Gains Tax</li>
        <li>Photocopy of Title (if titled)</li>
        <li>Clearance from the Department of Agrarian Reform (if agricultural)</li>
        <li>Processing Fee</li>
        <li>Copy of approved subdivision plan (segregation, consolidation)</li>
      </ul>

      <h3>Procedures</h3>
      <ol className="department-instructions">
        <li>
          Inform the Officer of the Day (OD) of the request. The OD provides a Service Slip for
          endorsement to the Tax Assessment Division (TAD) Chief.
        </li>
        <li>
          Submit the Service Slip and required documents to the TAD Chief and wait for the evaluation.
          The TAD Chief assigns the request to a Local Assessment Operations Officer (LAOO).
        </li>
        <li>
          The LAOO prepares the following documents.
          <ul className="department-instructions">
            <li>Field Appraisal Assessment Sheet (FAAS)</li>
            <li>Property Record Form (PRF)</li>
            <li>Tax Declaration (TD)</li>
          </ul>
        </li>
        <li>
          The TAD Chief evaluates and signs the updated Tax Declaration. The Taxmapping Division (TMD)
          Chief records the transaction in the Taxmapping Control Roll (TMCR). The Assistant City
          Assessor reviews the updated declaration, and the City Assessor approves and signs it.
        </li>
        <li>
          The office numbers the Tax Declaration and issues it to the client. The office retrieves
          the Service Slip, including any comments from the client.
        </li>
      </ol>
    </section>

    <section className="department-section" aria-labelledby="assessment-services-title">
      <h2 id="assessment-services-title">Assessment Services</h2>
      <ul className="department-instructions">
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-assessment-taxdec.html">Tax Declaration &amp; Property Holdings</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-assessment-revision.html">Cancelling, Revising or Correcting Assessment</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-assessment-annotation.html">Annotating Loans Mortgages on Tax Dec</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-assessment-history.html">Verifying History of Real Property Tax Dec</a></li>
        <li><a className="department-link" href="https://www.getafe.gov.ph/svc-assessment-vicinity.html">Verifying Property Location &amp; Vicinity</a></li>
      </ul>
    </section>
  </>
}
