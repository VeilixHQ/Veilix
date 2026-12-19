import type { HomeText } from '@/lib/translations-home'
import { Container } from '@/components/ui'

export function Compare({ text }: { text: HomeText['compare'] }) {
  return (
    <section className="home-section compare-section" aria-labelledby="home-compare">
      <Container>
        <div className="home-head">
          <h2 id="home-compare" className="ui-h1">{text.title}</h2>
          <p>{text.sub}</p>
        </div>
        <table className="compare">
          <caption className="sr-only">{text.caption}</caption>
          <thead>
            <tr>
              {text.cols.map(col => <th key={col} scope="col">{col}</th>)}
            </tr>
          </thead>
          <tbody>
            {text.rows.map(([situation, without, withAlias]) => (
              <tr key={situation}>
                <th scope="row">{situation}</th>
                <td data-label={text.short[0]}>{without}</td>
                <td data-label={text.short[1]} className="compare__good">{withAlias}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Container>
    </section>
  )
}
